import { Errors } from '../common/errors';
import { type Tx } from '../database/prisma-client';
import { type StockMovementKind } from '../generated/prisma/client';

/**
 * Store platform M3: the only code that writes stock. Every change is one movement row (server
 * time, actor, reason, reference) and the lot's cached quantity moves with it in the same
 * transaction. Runs inside the organization's row-level security context.
 */
export interface MoveRef {
  refType?: string;
  refId?: string;
  reason?: string | null;
}

export async function defaultLocation(tx: Tx, organizationId: string): Promise<string> {
  const found = await tx.stockLocation.findFirst({
    where: { organizationId, isDefault: true, archivedAt: null },
    select: { id: true },
  });
  if (found) return found.id;
  const created = await tx.stockLocation.create({
    data: { organizationId, name: 'Main', isDefault: true },
    select: { id: true },
  });
  return created.id;
}

export async function resolveLocation(
  tx: Tx,
  organizationId: string,
  locationId: string | undefined,
): Promise<string> {
  if (!locationId) return defaultLocation(tx, organizationId);
  const loc = await tx.stockLocation.findFirst({
    where: { id: locationId, organizationId, archivedAt: null },
    select: { id: true },
  });
  if (!loc) throw Errors.validation({ locationId: ['Unknown or archived location.'] });
  return loc.id;
}

/** Adds stock to the lot with this expiry and code (made when missing). */
export async function addStock(
  tx: Tx,
  o: {
    organizationId: string;
    productId: string;
    locationId: string;
    quantity: number;
    kind: StockMovementKind;
    actorId: string;
    expiresOn?: string | null;
    lotCode?: string | null;
    /** On a receipt: what one item cost (won). */
    unitCost?: number | null;
    /** On a returned sale (a refund): the price the item was sold at. */
    unitPrice?: number | null;
  } & MoveRef,
) {
  const expiresOn = o.expiresOn ? new Date(`${o.expiresOn}T00:00:00Z`) : null;
  let lot = await tx.stockLot.findFirst({
    where: {
      organizationId: o.organizationId,
      productId: o.productId,
      locationId: o.locationId,
      expiresOn,
      lotCode: o.lotCode ?? null,
    },
  });
  lot ??= await tx.stockLot.create({
    data: {
      organizationId: o.organizationId,
      productId: o.productId,
      locationId: o.locationId,
      expiresOn,
      lotCode: o.lotCode ?? null,
    },
  });
  await tx.stockLot.update({
    where: { id: lot.id },
    data: { quantity: { increment: o.quantity } },
  });
  await tx.stockMovement.create({
    data: {
      organizationId: o.organizationId,
      productId: o.productId,
      locationId: o.locationId,
      lotId: lot.id,
      kind: o.kind,
      quantity: o.quantity,
      reason: o.reason ?? null,
      refType: o.refType ?? null,
      refId: o.refId ?? null,
      actorId: o.actorId,
      unitCost: o.unitCost ?? null,
      unitPrice: o.unitPrice ?? null,
    },
  });
  return lot.id;
}

/**
 * Takes stock away, soonest expiry first (lots without a date last), or from one named lot.
 * When there is not enough, the rest is taken from the newest lot anyway so the books match what
 * physically left; `short` reports how much was missing.
 */
export async function takeStock(
  tx: Tx,
  o: {
    organizationId: string;
    productId: string;
    quantity: number;
    kind: StockMovementKind;
    actorId: string;
    lotId?: string;
    locationId?: string;
    /** On a sale: the price charged for one item, when it was not the shelf price. */
    unitPrice?: number;
    /** Decided 2026-12-10: when it really happened, when earlier than now (a POS import). */
    occurredAt?: Date;
    occurredTimeKnown?: boolean;
  } & MoveRef,
): Promise<{ short: number }> {
  const lots = await tx.stockLot.findMany({
    where: {
      organizationId: o.organizationId,
      productId: o.productId,
      ...(o.lotId ? { id: o.lotId } : { quantity: { gt: 0 } }),
      ...(o.locationId ? { locationId: o.locationId } : {}),
    },
    orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
  });
  if (o.lotId && !lots.length) throw Errors.validation({ lotId: ['Unknown lot.'] });
  let left = o.quantity;
  const plan: { lotId: string; locationId: string; take: number }[] = [];
  for (const lot of lots) {
    if (left === 0) break;
    const take = Math.min(left, Math.max(lot.quantity, 0));
    if (take > 0) {
      plan.push({ lotId: lot.id, locationId: lot.locationId, take });
      left -= take;
    }
  }
  const short = left;
  if (left > 0) {
    // Not enough recorded: the rest goes negative on the last lot (or a new lot at the default
    // location), so the shortfall shows on the stock screen until someone counts.
    const last = lots.at(-1);
    const locationId = last?.locationId ?? (await defaultLocation(tx, o.organizationId));
    const lotId =
      last?.id ??
      (
        await tx.stockLot.create({
          data: { organizationId: o.organizationId, productId: o.productId, locationId },
        })
      ).id;
    const existing = plan.find((p) => p.lotId === lotId);
    if (existing) existing.take += left;
    else plan.push({ lotId, locationId, take: left });
  }
  for (const p of plan) {
    await tx.stockLot.update({ where: { id: p.lotId }, data: { quantity: { decrement: p.take } } });
    await tx.stockMovement.create({
      data: {
        organizationId: o.organizationId,
        productId: o.productId,
        locationId: p.locationId,
        lotId: p.lotId,
        kind: o.kind,
        quantity: -p.take,
        reason: o.reason ?? null,
        refType: o.refType ?? null,
        refId: o.refId ?? null,
        actorId: o.actorId,
        unitPrice: o.unitPrice ?? null,
        occurredAt: o.occurredAt ?? null,
        occurredTimeKnown: o.occurredTimeKnown ?? true,
      },
    });
  }
  return { short };
}

/**
 * Store platform M3: a distributor's completed delivery takes the delivered quantities out of its
 * stock, soonest expiry first. Runs once per delivery.
 */
export async function shipDelivery(
  tx: Tx,
  organizationId: string,
  deliveryId: string,
  actorId: string,
): Promise<void> {
  const done = await tx.stockMovement.findFirst({
    where: { organizationId, refType: 'delivery', refId: deliveryId, kind: 'delivery_out' },
    select: { id: true },
  });
  if (done) return;
  const lines = await tx.deliveryLine.findMany({
    where: { deliveryId, organizationId, deliveredQuantity: { gt: 0 } },
    select: { productId: true, deliveredQuantity: true },
  });
  for (const l of lines) {
    await takeStock(tx, {
      organizationId,
      productId: l.productId,
      quantity: l.deliveredQuantity,
      kind: 'delivery_out',
      actorId,
      refType: 'delivery',
      refId: deliveryId,
    });
  }
}

/**
 * Decided 2026-12-10 (owner): what a delivery put into a store's stock and is still counted as
 * in, per store product: its receipts less what was taken out again for a correction. Empty when
 * the delivery is not (or no longer) in stock.
 */
export async function deliveryInStock(
  tx: Tx,
  organizationId: string,
  deliveryId: string,
): Promise<Map<string, number>> {
  const rows = await tx.stockMovement.groupBy({
    by: ['productId'],
    where: { organizationId, refType: 'delivery', refId: deliveryId },
    _sum: { quantity: true },
  });
  return new Map(
    rows.flatMap((r) => ((r._sum.quantity ?? 0) > 0 ? [[r.productId, r._sum.quantity!]] : [])),
  );
}

/**
 * Decided 2026-12-12 (owner): everything a delivery moved in a store's stock, per store product,
 * zeros included: its receipts less what was taken out again. Empty when it was never in stock.
 */
export async function deliveryNet(
  tx: Tx,
  organizationId: string,
  deliveryId: string,
): Promise<Map<string, number>> {
  const rows = await tx.stockMovement.groupBy({
    by: ['productId'],
    where: { organizationId, refType: 'delivery', refId: deliveryId },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.productId, r._sum.quantity ?? 0]));
}
