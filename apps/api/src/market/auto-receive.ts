import { type AuditActor, type AuditService } from '../audit/audit.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type NotificationsService } from '../notifications/notifications.service';
import { addStock, defaultLocation } from './stock-ledger';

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
 * Decided 2026-12-11 (owner): when a store that turned on "put accepted deliveries into stock"
 * has a delivery confirmed (it accepts it, or its seller needs no acceptance), every delivered
 * line goes into stock at the item with the same barcode (or the item matched last time), at the
 * delivered quantity and the delivery's price. If any line has no match, nothing is taken in and
 * the store's admins are asked to choose, so a delivery is never half in stock. Taken in once:
 * a delivery already in stock is left alone. Audited in the store's organization.
 *
 * Returns the transaction to `backTo` (the caller's organization) before it ends.
 */
export async function autoReceiveDelivery(
  tx: Tx,
  deps: { audit: AuditService; notifications: NotificationsService },
  deliveryId: string,
  actor: AuditActor,
  backTo: string,
): Promise<'off' | 'already' | 'received' | 'needs_match' | 'empty'> {
  const d = await tx.delivery.findFirst({
    where: { id: deliveryId },
    include: { lines: true, bakery: { select: { name: true } } },
  });
  if (!d) return 'off';
  try {
    await switchOrganization(tx, d.contractorOrgId);
    const store = await tx.organization.findUnique({
      where: { id: d.contractorOrgId },
      select: { autoReceiveDeliveries: true },
    });
    if (!store?.autoReceiveDeliveries) return 'off';
    const already = await tx.stockMovement.findFirst({
      where: { organizationId: d.contractorOrgId, refType: 'delivery', refId: d.id },
      select: { id: true },
    });
    if (already) return 'already';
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
      await deps.notifications.notify(tx, {
        organizationId: d.contractorOrgId,
        userIds: await deps.notifications.admins(tx, d.contractorOrgId),
        type: 'stock.receive_needed',
        payload: {
          deliveryId: d.id,
          deliveryDate: d.deliveryDate.toISOString().slice(0, 10),
          supplier: d.bakery.name,
          items: missing.map((l) => l.productName),
        },
        dedupeKey: `receive:${d.id}`,
      });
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
    await deps.audit.record(tx, {
      organizationId: d.contractorOrgId,
      actor,
      action: 'stock.auto_receive',
      entity: 'delivery',
      entityId: d.id,
      after: { lines: taken, reason: 'auto_receive_on' },
    });
    return 'received';
  } finally {
    await switchOrganization(tx, backTo);
  }
}
