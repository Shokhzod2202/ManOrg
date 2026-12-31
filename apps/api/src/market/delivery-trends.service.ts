import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Errors } from '../common/errors';
import { isSeller } from '../common/org-types';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, dateRange, localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';

export const deliveryTrendsQuery = z.strictObject({
  days: z.coerce.number().int().min(7).max(180).default(30),
  /** Only what this store bought. */
  storeId: z.uuid().optional(),
  /** Only this product. */
  productId: z.uuid().optional(),
});
export type DeliveryTrendsQuery = z.infer<typeof deliveryTrendsQuery>;

/** Deliveries with their value set; corrections later change the lines, so this follows them. */
const VALUED = ['completed', 'confirmed', 'change_requested'] as const;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** In percent against the days before; null when there was nothing to compare with. */
export function changeOf(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null;
}

interface Sum {
  name: string;
  total: number;
  units: number;
  previousTotal: number;
  previousUnits: number;
  lastOn: string | null;
}

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-distributor-trends.md): what a seller delivered, by
 * store and by product, against the same number of days before. Money is the delivered quantity at
 * the price of the delivery (F-001), never the ordered one.
 */
@Injectable()
export class DeliveryTrendsService {
  constructor(private readonly db: DatabaseService) {}

  trends(user: AuthUser, org: OrgContext, q: DeliveryTrendsQuery) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
    const organizationId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const { timezone } = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { timezone: true },
      });
      const to = localDate(timezone);
      const from = addDays(to, -(q.days - 1));
      const before = { from: addDays(from, -q.days), to: addDays(from, -1) };
      const lines = await tx.deliveryLine.findMany({
        where: {
          organizationId,
          deliveredQuantity: { gt: 0 },
          ...(q.storeId ? { contractorOrgId: q.storeId } : {}),
          ...(q.productId ? { productId: q.productId } : {}),
          delivery: {
            status: { in: [...VALUED] },
            deliveryDate: { gte: day(before.from), lte: day(to) },
          },
        },
        orderBy: { delivery: { deliveryDate: 'asc' } },
        select: {
          productId: true,
          productName: true,
          contractorOrgId: true,
          deliveredQuantity: true,
          lineValue: true,
          delivery: { select: { deliveryDate: true } },
        },
      });
      const names = new Map(
        (
          await tx.organization.findMany({
            where: { id: { in: [...new Set(lines.map((l) => l.contractorOrgId))] } },
            select: { id: true, name: true },
          })
        ).map((o) => [o.id, o.name]),
      );
      const stores = new Map<string, Sum>();
      const products = new Map<string, Sum>();
      const byDate = new Map<string, number>();
      const sum = { total: 0, units: 0, previousTotal: 0, previousUnits: 0 };
      for (const l of lines) {
        const date = iso(l.delivery.deliveryDate);
        const value = l.lineValue ?? 0;
        const now = date >= from;
        const add = (map: Map<string, Sum>, id: string, name: string) => {
          const s = map.get(id) ?? {
            name,
            total: 0,
            units: 0,
            previousTotal: 0,
            previousUnits: 0,
            lastOn: null,
          };
          // The lines come oldest first, so the newest name and day stay.
          s.name = name;
          s.lastOn = date;
          if (now) {
            s.total += value;
            s.units += l.deliveredQuantity;
          } else {
            s.previousTotal += value;
            s.previousUnits += l.deliveredQuantity;
          }
          map.set(id, s);
        };
        add(stores, l.contractorOrgId, names.get(l.contractorOrgId) ?? '');
        add(products, l.productId, l.productName);
        if (now) {
          sum.total += value;
          sum.units += l.deliveredQuantity;
          byDate.set(date, (byDate.get(date) ?? 0) + value);
        } else {
          sum.previousTotal += value;
          sum.previousUnits += l.deliveredQuantity;
        }
      }
      const rows = (map: Map<string, Sum>) =>
        [...map.entries()]
          .map(([id, s]) => ({ id, ...s, change: changeOf(s.total, s.previousTotal) }))
          .sort(
            (a, b) =>
              b.total - a.total ||
              b.previousTotal - a.previousTotal ||
              a.name.localeCompare(b.name),
          );
      return {
        days: q.days,
        from,
        to,
        previous: before,
        ...sum,
        change: changeOf(sum.total, sum.previousTotal),
        byDate: dateRange(from, to).map((date) => ({ date, total: byDate.get(date) ?? 0 })),
        stores: rows(stores),
        products: rows(products),
      };
    });
  }
}
