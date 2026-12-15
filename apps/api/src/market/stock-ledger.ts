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
    /**
     * Decided 2026-12-15: units of `quantity` that do not go back on the shelf
     * (a refund of a sale that was short). The movement still records the full
     * `quantity`, so the sales report reverses the whole refund.
     */
    shortQuantity?: number | null;
  } & MoveRef,
) {
  const short = Math.max(0, o.shortQuantity ?? 0);
  const intoLot = o.quantity - short;
  const expiresOn = o.expiresOn ? new Date(`${o.expiresOn}T00:00:00Z`) : null;
  let lotId: string | null = null;
  if (intoLot > 0) {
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
      data: { quantity: { increment: intoLot } },
    });
    lotId = lot.id;
  }
  await tx.stockMovement.create({
    data: {
      organizationId: o.organizationId,
      productId: o.productId,
      locationId: o.locationId,
      lotId,
      kind: o.kind,
      quantity: o.quantity,
      reason: o.reason ?? null,
      refType: o.refType ?? null,
      refId: o.refId ?? null,
      actorId: o.actorId,
      unitCost: o.unitCost ?? null,
      unitPrice: o.unitPrice ?? null,
      shortQuantity: short > 0 ? short : null,
    },
  });
  return lotId;
}

/**
 * How many units of a refund go back on the shelf.
 *
 * `sold` is the full quantity on the sale (the movement quantity, which stays the amount
 * charged). `short` is how many of those never left the shelf. `alreadyRestored` is what
 * earlier refunds of the same sale already put back. A partial refund restores stock only
 * up to what is still out, and never more than actually left (`sold - short`).
 */
export function restorationPlan(o: {
  sold: number;
  short: number;
  alreadyRestored: number;
  refundUnits: number;
}): { restore: number; short: number } {
  const leftShelf = Math.max(0, o.sold - Math.max(0, o.short));
  const returnable = Math.max(0, leftShelf - Math.max(0, o.alreadyRestored));
  const restore = Math.min(Math.max(0, o.refundUnits), returnable);
  return { restore, short: Math.max(0, o.refundUnits) - restore };
}

/** What a sale's movements put on the shelf, and what refunds have already put back. */
export function shelfFromMovements(moves: { quantity: number; shortQuantity: number | null }[]): {
  sold: number;
  short: number;
  restored: number;
} {
  let sold = 0;
  let short = 0;
  let restored = 0;
  for (const m of moves) {
    if (m.quantity < 0) {
      sold += -m.quantity;
      short += m.shortQuantity ?? 0;
    } else if (m.quantity > 0) {
      restored += Math.max(0, m.quantity - (m.shortQuantity ?? 0));
    }
  }
  return { sold, short, restored };
}

/**
 * Takes stock away, soonest expiry first (lots without a date last), or from one named lot.
 *
 * Decided 2026-12-15: lots stop at 0. The movement's quantity is still the full amount asked
 * for (a sale keeps its quantity and price, so revenue and cost do not change), and
 * `short_quantity` is the part that was not on the shelf. No new negative lot is created.
 * Lots that are already negative are left as they are. `short` reports how much was missing.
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
  const plan: { lotId: string | null; locationId: string; take: number; short: number }[] = [];
  for (const lot of lots) {
    if (left === 0) break;
    const take = Math.min(left, Math.max(lot.quantity, 0));
    if (take > 0) {
      plan.push({ lotId: lot.id, locationId: lot.locationId, take, short: 0 });
      left -= take;
    }
  }
  const short = left;
  if (short > 0) {
    const last = plan.at(-1);
    if (last) last.short = short;
    else {
      // Nothing available. Record the full take without a new lot and without
      // touching a lot that is already at or below zero.
      const named = o.lotId ? lots[0] : undefined;
      plan.push({
        lotId: named?.id ?? null,
        locationId:
          named?.locationId ?? o.locationId ?? (await defaultLocation(tx, o.organizationId)),
        take: 0,
        short,
      });
    }
  }
  for (const p of plan) {
    if (p.take > 0 && p.lotId) {
      await tx.stockLot.update({
        where: { id: p.lotId },
        data: { quantity: { decrement: p.take } },
      });
    }
    await tx.stockMovement.create({
      data: {
        organizationId: o.organizationId,
        productId: o.productId,
        locationId: p.locationId,
        lotId: p.lotId,
        kind: o.kind,
        // Full amount on this slice: what left the lot, plus the short on the last slice.
        quantity: -(p.take + p.short),
        shortQuantity: p.short > 0 ? p.short : null,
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
 * Products that need a count: any movement since the last logged count (a stock count that
 * was not rejected; ever, when none was logged) has short_quantity > 0. One query pair for
 * the whole list, so a stock page does not ask once per product. A logged count clears it;
 * a rejected count does not.
 */
export async function productsNeedingCount(
  tx: Tx,
  organizationId: string,
  productId?: string,
): Promise<Set<string>> {
  // Sequential: an interactive transaction must not run two queries at once.
  const shorts = await tx.stockMovement.findMany({
    where: {
      organizationId,
      shortQuantity: { gt: 0 },
      ...(productId ? { productId } : {}),
    },
    select: { productId: true, createdAt: true },
  });
  const counts = await tx.stockCount.findMany({
    where: { organizationId, status: { not: 'rejected' } },
    select: { submittedAt: true, lines: true },
  });
  const lastCount = new Map<string, number>();
  for (const c of counts) {
    const at = c.submittedAt.getTime();
    const lines = c.lines as { productId?: string }[] | null;
    if (!Array.isArray(lines)) continue;
    for (const l of lines) {
      if (!l?.productId) continue;
      if (productId && l.productId !== productId) continue;
      const prev = lastCount.get(l.productId);
      if (prev === undefined || at > prev) lastCount.set(l.productId, at);
    }
  }
  const need = new Set<string>();
  for (const m of shorts) {
    const cutoff = lastCount.get(m.productId);
    if (cutoff === undefined || m.createdAt.getTime() > cutoff) need.add(m.productId);
  }
  return need;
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
