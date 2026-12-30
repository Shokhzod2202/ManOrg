import { Injectable } from '@nestjs/common';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';

/** The pace is read over this many days, and stock that lasts longer than this is slow. */
export const SLOW_DAYS = 90;
/** Stock newer than this has not had its chance yet. */
export const NEW_DAYS = 30;

/** Slow: at this pace what is on the shelf lasts longer than SLOW_DAYS, or nothing was sold. */
export function isSlow(onHand: number, sold: number, days: number): boolean {
  if (onHand <= 0) return false;
  return sold <= 0 || (onHand / sold) * days > SLOW_DAYS;
}

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-margin-and-slow-sellers.md): what stands on the
 * shelf and hardly sells, with the money in it. Items first stocked less than a month ago, and
 * items the store stopped selling, are left out.
 */
@Injectable()
export class SlowSellersService {
  constructor(private readonly db: DatabaseService) {}

  list(user: AuthUser, org: OrgContext) {
    const organizationId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const { timezone: tz } = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { timezone: true },
      });
      const today = localDate(tz);
      const since = zonedToUtc(addDays(today, -(SLOW_DAYS - 1)), '00:00', tz);
      const newSince = zonedToUtc(addDays(today, -NEW_DAYS), '00:00', tz);
      const products = await tx.product.findMany({
        where: {
          organizationId,
          deletedAt: null,
          sellingStoppedAt: null,
          stockLots: { some: { quantity: { gt: 0 } } },
        },
        select: { id: true, name: true, stockLots: { select: { quantity: true } } },
      });
      const ids = products.map((p) => p.id);
      const first = await tx.stockMovement.groupBy({
        by: ['productId'],
        where: { organizationId, productId: { in: ids } },
        _min: { createdAt: true, occurredAt: true },
      });
      const moves = await tx.stockMovement.findMany({
        where: { organizationId, productId: { in: ids }, kind: 'sale' },
        select: { productId: true, quantity: true, occurredAt: true, createdAt: true },
      });
      const receipts = await tx.stockMovement.findMany({
        where: {
          organizationId,
          productId: { in: ids },
          kind: 'receive',
          unitCost: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        distinct: ['productId'],
        select: { productId: true, unitCost: true },
      });
      const firstAt = new Map(
        first.map((f) => [
          f.productId,
          Math.min(
            f._min.createdAt?.getTime() ?? Infinity,
            f._min.occurredAt?.getTime() ?? Infinity,
          ),
        ]),
      );
      const cost = new Map(receipts.map((r) => [r.productId, r.unitCost!]));
      const sold = new Map<string, number>();
      const last = new Map<string, Date>();
      for (const m of moves) {
        const at = m.occurredAt ?? m.createdAt;
        if (at >= since) sold.set(m.productId, (sold.get(m.productId) ?? 0) - m.quantity);
        // A refund comes back as a sale of less than nothing; it is not the last time it sold.
        if (m.quantity < 0 && at > (last.get(m.productId) ?? new Date(0)))
          last.set(m.productId, at);
      }
      const items = products
        .map((p) => {
          const onHand = p.stockLots.reduce((n, l) => n + l.quantity, 0);
          const units = Math.max(0, sold.get(p.id) ?? 0);
          const started = firstAt.get(p.id) ?? Infinity;
          // An item stocked in the middle of the 90 days sold over fewer of them.
          const days = Math.min(SLOW_DAYS, Math.ceil((Date.now() - started) / 86_400_000));
          const unitCost = cost.get(p.id) ?? null;
          const lastSold = last.get(p.id);
          return {
            productId: p.id,
            name: p.name,
            onHand,
            sold: units,
            lastSoldOn: lastSold ? localDate(tz, lastSold) : null,
            /** How long the shelf lasts at this pace; null when nothing was sold. */
            daysLeft: units > 0 ? Math.floor((onHand / units) * days) : null,
            value: unitCost === null ? null : unitCost * onHand,
            slow: started <= newSince.getTime() && isSlow(onHand, units, days),
          };
        })
        .filter((i) => i.slow)
        .map(({ slow: _, ...i }) => i)
        .sort(
          (a, b) =>
            (b.value ?? -1) - (a.value ?? -1) ||
            b.onHand - a.onHand ||
            a.name.localeCompare(b.name),
        );
      return {
        days: SLOW_DAYS,
        newDays: NEW_DAYS,
        value: items.reduce((n, i) => n + (i.value ?? 0), 0),
        uncosted: items.filter((i) => i.value === null).length,
        items,
      };
    });
  }
}
