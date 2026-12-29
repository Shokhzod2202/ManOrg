import { type AuditActor, type AuditService } from '../audit/audit.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type NotificationsService } from '../notifications/notifications.service';
import { sellAgain } from './selling';
import { addStock, defaultLocation, deliveryInStock, deliveryNet, takeStock } from './stock-ledger';

/**
 * Decided 2026-12-09 (owner): a supplier's product and a store's item are the same when they
 * share a barcode, whatever their names or codes; a match chosen by hand is remembered too.
 * Bakeries and distributors alike (decided 2026-12-11, owner). Leaves the transaction in the
 * store's organization.
 */
export async function supplierMatches(
  tx: Tx,
  storeOrgId: string,
  supplierId: string,
  supplierProductIds: string[],
) {
  await switchOrganization(tx, supplierId);
  const theirs = await tx.product.findMany({
    where: { organizationId: supplierId, id: { in: supplierProductIds } },
    select: {
      id: true,
      name: true,
      packQuantity: true,
      packUnit: true,
      halalStatus: true,
      barcodes: { select: { barcode: true, unitsPerScan: true }, orderBy: { createdAt: 'asc' } },
    },
  });
  await switchOrganization(tx, storeOrgId);
  const codes = theirs.flatMap((p) => p.barcodes.map((b) => b.barcode));
  const [ours, maps] = await Promise.all([
    tx.productBarcode.findMany({
      where: { organizationId: storeOrgId, barcode: { in: codes }, product: { deletedAt: null } },
      select: { barcode: true, product: { select: { id: true, name: true } } },
    }),
    tx.supplierProductMap.findMany({
      where: { organizationId: storeOrgId, supplierProductId: { in: supplierProductIds } },
      select: { supplierProductId: true, productId: true },
    }),
  ]);
  const names = new Map(
    (
      await tx.product.findMany({
        where: {
          organizationId: storeOrgId,
          deletedAt: null,
          id: { in: maps.map((m) => m.productId) },
        },
        select: { id: true, name: true },
      })
    ).map((p) => [p.id, p]),
  );
  const byBarcode = new Map(ours.map((b) => [b.barcode, b.product]));
  const remembered = new Map(
    maps.flatMap((m) => {
      const p = names.get(m.productId);
      return p ? [[m.supplierProductId, p] as const] : [];
    }),
  );
  return new Map(
    theirs.map((p) => {
      const hit = p.barcodes.map((b) => byBarcode.get(b.barcode)).find((x) => x);
      const known = remembered.get(p.id);
      const match = hit
        ? { id: hit.id, name: hit.name, by: 'barcode' as const }
        : known
          ? { id: known.id, name: known.name, by: 'remembered' as const }
          : null;
      return [p.id, { supplier: p, match }];
    }),
  );
}

/**
 * Decided 2026-12-13 (owner, issue #53): Auto Stock In is on for a delivery when the store-wide
 * switch ("Auto Stock In for all suppliers", organizations.auto_receive_deliveries) is on, or the
 * store turned it on for that delivery's supplier. Every supplier starts off (no row). Reads in the
 * store's organization, so the transaction must be there.
 */
export async function autoStockInOn(tx: Tx, storeOrgId: string, supplierOrgId: string) {
  const [store, supplier] = await Promise.all([
    tx.organization.findUnique({
      where: { id: storeOrgId },
      select: { autoReceiveDeliveries: true },
    }),
    tx.storeSupplierAutoStockIn.findUnique({
      where: { organizationId_supplierOrgId: { organizationId: storeOrgId, supplierOrgId } },
      select: { autoStockIn: true },
    }),
  ]);
  return Boolean(store?.autoReceiveDeliveries || supplier?.autoStockIn);
}

type Done = 'received' | 'needs_match' | 'empty' | 'corrected' | 'unchanged';
/** What the switch did to a delivery (see autoReceiveDelivery). */
export type AutoStockResult = 'off' | 'already' | Done;

/** The audit actions the switch writes; the delivery screen reads them back. */
export const AUTO_RECEIVE = 'stock.auto_receive';
export const AUTO_CORRECT = 'stock.auto_correct';

/**
 * Auto Stock In. Decided 2026-12-11 (owner): when a store that turned on Auto Stock In (since
 * 2026-12-13, #53: for all suppliers, or for this delivery's supplier; see autoStockInOn) has a
 * delivery confirmed (it accepts it, or its seller needs no
 * acceptance), every delivered line goes into stock at the item with the same barcode (or the
 * item matched last time), at the delivered quantity and the delivery's price. If any line has no
 * match, nothing is taken in and the store's admins are asked to choose, so a delivery is never
 * half in stock. Taken in once: a delivery already in stock is left alone.
 *
 * Decided 2026-12-12 (owner): with `correction`, an approved correction of a delivery that was
 * already in this store's stock (taken in by the switch or by hand, before or after the switch
 * was turned on) moves the stock to the corrected quantities: per item, the difference between
 * the corrected quantity and what this delivery still counts in stock. More comes in as a
 * receipt at the delivery's price; less goes out as a correction. Lots stop at 0 when some
 * was already sold (decided 2026-12-15): the movement still records the full amount, and
 * short_quantity is what was not on the shelf, so the delivery's net still reaches the
 * corrected quantity and running it again changes nothing. Audited in the store's organization.
 *
 * Returns the transaction to `backTo` (the caller's organization) before it ends.
 */
export async function autoReceiveDelivery(
  tx: Tx,
  deps: { audit: AuditService; notifications: NotificationsService },
  deliveryId: string,
  actor: AuditActor,
  backTo: string,
  correction?: { requestId: string },
): Promise<AutoStockResult> {
  const d = await tx.delivery.findFirst({
    where: { id: deliveryId },
    include: { lines: true, bakery: { select: { name: true } } },
  });
  if (!d) return 'off';
  try {
    await switchOrganization(tx, d.contractorOrgId);
    if (!(await autoStockInOn(tx, d.contractorOrgId, d.organizationId))) return 'off';
    const net = await deliveryNet(tx, d.contractorOrgId, d.id);
    // A correction of a delivery that went into stock at some point: the stock follows it.
    if (correction && net.size) return await correctStock(tx, deps, d, net, actor, correction);
    // In stock already (and not taken out again for a correction): left alone.
    if ((await deliveryInStock(tx, d.contractorOrgId, d.id)).size) return 'already';
    const lines = d.lines.filter((l) => l.deliveredQuantity > 0);
    if (!lines.length) return 'empty';
    const found = await supplierMatches(
      tx,
      d.contractorOrgId,
      d.organizationId,
      lines.map((l) => l.productId),
    );
    const missing = lines.filter((l) => !found.get(l.productId)?.match);
    if (missing.length) {
      await askToChoose(tx, deps, d, missing);
      return 'needs_match';
    }
    const locationId = await defaultLocation(tx, d.contractorOrgId);
    const taken: { productId: string; supplierProductId: string; quantity: number }[] = [];
    for (const l of lines) {
      const productId = found.get(l.productId)!.match!.id;
      await addStock(tx, {
        organizationId: d.contractorOrgId,
        productId,
        locationId,
        quantity: l.deliveredQuantity,
        kind: 'receive',
        actorId: actor.id,
        refType: 'delivery',
        refId: d.id,
        unitCost: l.unitPrice,
      });
      taken.push({ productId, supplierProductId: l.productId, quantity: l.deliveredQuantity });
    }
    await sellAgain(tx, deps.audit, {
      organizationId: d.contractorOrgId,
      actor: actor,
      productIds: taken.map((l) => l.productId),
      reason: 'stock_in',
    });
    await deps.audit.record(tx, {
      organizationId: d.contractorOrgId,
      actor,
      action: AUTO_RECEIVE,
      entity: 'delivery',
      entityId: d.id,
      after: { lines: taken, reason: 'auto_receive_on' },
    });
    return 'received';
  } finally {
    await switchOrganization(tx, backTo);
  }
}

interface DeliveryForStock {
  id: string;
  organizationId: string;
  contractorOrgId: string;
  deliveryDate: Date;
  bakery: { name: string };
  lines: {
    productId: string;
    productName: string;
    deliveredQuantity: number;
    unitPrice: number | null;
  }[];
}

/** The store's admins are asked to choose items for lines without a match (one notice). */
async function askToChoose(
  tx: Tx,
  deps: { notifications: NotificationsService },
  d: DeliveryForStock,
  missing: { productName: string }[],
  correction = false,
) {
  await deps.notifications.notify(tx, {
    organizationId: d.contractorOrgId,
    userIds: await deps.notifications.adminsAndManagers(tx, d.contractorOrgId),
    type: 'stock.receive_needed',
    payload: {
      deliveryId: d.id,
      deliveryDate: d.deliveryDate.toISOString().slice(0, 10),
      supplier: d.bakery.name,
      items: missing.map((l) => l.productName),
      ...(correction ? { correction: true } : {}),
    },
    dedupeKey: `receive:${d.id}${correction ? ':correction' : ''}`,
  });
}

/**
 * Decided 2026-12-12 (owner): stock follows an approved correction (see autoReceiveDelivery).
 * Lines are matched to the store's items as when taking a delivery in. A corrected line with no
 * match cannot be counted: its quantity is left for the admins (asked as for a new delivery), and
 * items this delivery put in that no line points to any more are then left alone too, since they
 * may be that line's.
 */
async function correctStock(
  tx: Tx,
  deps: { audit: AuditService; notifications: NotificationsService },
  d: DeliveryForStock,
  net: Map<string, number>,
  actor: AuditActor,
  correction: { requestId: string },
): Promise<AutoStockResult> {
  const found = await supplierMatches(
    tx,
    d.contractorOrgId,
    d.organizationId,
    d.lines.map((l) => l.productId),
  );
  const expected = new Map<string, { quantity: number; unitCost: number | null }>();
  const missing: DeliveryForStock['lines'] = [];
  for (const l of d.lines) {
    const own = found.get(l.productId)?.match?.id;
    if (!own) {
      if (l.deliveredQuantity > 0) missing.push(l);
      continue;
    }
    const was = expected.get(own);
    expected.set(own, {
      quantity: (was?.quantity ?? 0) + l.deliveredQuantity,
      unitCost: was?.unitCost ?? l.unitPrice,
    });
  }
  const changes: { productId: string; from: number; to: number }[] = [];
  for (const productId of new Set([...expected.keys(), ...net.keys()])) {
    const want = expected.get(productId);
    if (!want && missing.length) continue;
    const from = net.get(productId) ?? 0;
    const to = want?.quantity ?? 0;
    if (from !== to) changes.push({ productId, from, to });
  }
  const reason = 'Delivery correction (Auto Stock In)';
  if (changes.length) {
    const locationId = await defaultLocation(tx, d.contractorOrgId);
    for (const c of changes) {
      if (c.to > c.from) {
        await addStock(tx, {
          organizationId: d.contractorOrgId,
          productId: c.productId,
          locationId,
          quantity: c.to - c.from,
          kind: 'receive',
          actorId: actor.id,
          reason,
          refType: 'delivery',
          refId: d.id,
          unitCost: expected.get(c.productId)?.unitCost ?? null,
        });
      } else {
        await takeStock(tx, {
          organizationId: d.contractorOrgId,
          productId: c.productId,
          quantity: c.from - c.to,
          kind: 'adjust',
          actorId: actor.id,
          reason,
          refType: 'delivery',
          refId: d.id,
        });
      }
    }
    await deps.audit.record(tx, {
      organizationId: d.contractorOrgId,
      actor,
      action: AUTO_CORRECT,
      entity: 'delivery',
      entityId: d.id,
      before: Object.fromEntries(changes.map((c) => [c.productId, c.from])),
      after: {
        lines: changes.map((c) => ({ productId: c.productId, quantity: c.to })),
        requestId: correction.requestId,
        reason: 'auto_receive_on',
      },
    });
  }
  if (missing.length) await askToChoose(tx, deps, d, missing, true);
  return changes.length ? 'corrected' : 'unchanged';
}
