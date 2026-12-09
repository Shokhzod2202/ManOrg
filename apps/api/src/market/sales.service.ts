import { Injectable } from '@nestjs/common';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, dateRange, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { type SalesReportQuery } from './sales.schemas';

interface Range {
  from: string;
  to: string;
}

/** Which days a period covers, and the same span just before it to compare with. */
export function periodRanges(period: SalesReportQuery['period'], today: string) {
  if (period === 'today') {
    return {
      current: { from: today, to: today },
      previous: { from: addDays(today, -1), to: addDays(today, -1) },
    };
  }
  if (period === 'week') {
    return {
      current: { from: addDays(today, -6), to: today },
      previous: { from: addDays(today, -13), to: addDays(today, -7) },
    };
  }
  // This month so far, against the same days of last month (cut at its last day).
  const first = `${today.slice(0, 8)}01`;
  const lastMonthFirst = addDays(first, -1).slice(0, 8) + '01';
  const lastMonthEnd = addDays(first, -1);
  const sameDay = `${lastMonthFirst.slice(0, 8)}${today.slice(8)}`;
  return {
    current: { from: first, to: today },
    previous: { from: lastMonthFirst, to: sameDay < lastMonthEnd ? sameDay : lastMonthEnd },
  };
}

/** Korean VAT, included in a store's shelf prices: 10 of every 110 won. */
export const vatIn = (value: number) => Math.round((value * 10) / 110);

/**
 * Decided 2026-12-09 (owner): a store's sales on Today. Built on the "Sold" stock movements; each
 * sale is valued at the item's price on the moment it was sold (a running sale price first, else
 * the price then in effect). Items sold without a price count in units but not in money.
 * Profit is the price without VAT minus what the store last paid for the item before the sale
 * (kept on each receipt); sales of items with no known bought price are left out of profit.
 */
@Injectable()
export class SalesService {
  constructor(private readonly db: DatabaseService) {}

  report(user: AuthUser, org: OrgContext, q: SalesReportQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await tx.organization.findUnique({
        where: { id: org.organizationId },
        select: { timezone: true },
      });
      const tz = o?.timezone ?? 'Asia/Seoul';
      const today = localDate(tz);
      const { current, previous } = periodRanges(q.period, today);
      // The bars: the last 7 days, or each day of the month so far.
      const chart: Range = q.period === 'month' ? current : { from: addDays(today, -6), to: today };
      const earliest = [previous.from, chart.from].sort()[0]!;
      const sold = await this.sold(tx, org.organizationId, tz, earliest, today);

      const within = (r: Range) => sold.filter((s) => s.date >= r.from && s.date <= r.to);
      const sum = (rows: typeof sold) => ({
        total: rows.reduce((n, s) => n + (s.value ?? 0), 0),
        units: rows.reduce((n, s) => n + s.units, 0),
        profit: rows.reduce((n, s) => n + (s.profit ?? 0), 0),
      });
      const costed = (rows: typeof sold) => rows.filter((s) => s.profit !== null);
      const now = within(current);
      const byProduct = new Map<
        string,
        { productId: string; name: string; units: number; total: number; profit: number }
      >();
      for (const s of now) {
        const p = byProduct.get(s.productId) ?? {
          productId: s.productId,
          name: s.name,
          units: 0,
          total: 0,
          profit: 0,
        };
        p.units += s.units;
        p.total += s.value ?? 0;
        p.profit += s.profit ?? 0;
        byProduct.set(s.productId, p);
      }
      return {
        period: q.period,
        from: current.from,
        to: current.to,
        ...sum(now),
        unpricedUnits: now.filter((s) => s.value === null).reduce((n, s) => n + s.units, 0),
        // What profit is worked out from: sales with both a price and a bought price.
        vat: costed(now).reduce((n, s) => n + vatIn(s.value!), 0),
        cost: costed(now).reduce((n, s) => n + s.cost!, 0),
        costedTotal: costed(now).reduce((n, s) => n + s.value!, 0),
        uncostedUnits: now
          .filter((s) => s.value !== null && s.cost === null)
          .reduce((n, s) => n + s.units, 0),
        previous: { from: previous.from, to: previous.to, ...sum(within(previous)) },
        days: dateRange(chart.from, chart.to).map((date) => ({
          date,
          ...sum(sold.filter((s) => s.date === date)),
        })),
        products: [...byProduct.values()]
          .sort((a, b) => b.total - a.total || b.units - a.units || a.name.localeCompare(b.name))
          .slice(0, 5),
      };
    });
  }

  /** Every sale from `from` to `to` (local days), with its day, units and value. */
  private async sold(tx: Tx, organizationId: string, tz: string, from: string, to: string) {
    const rows = await tx.stockMovement.findMany({
      where: {
        organizationId,
        kind: 'sale',
        createdAt: {
          gte: zonedToUtc(from, '00:00', tz),
          lt: zonedToUtc(addDays(to, 1), '00:00', tz),
        },
      },
      select: {
        productId: true,
        quantity: true,
        createdAt: true,
        unitPrice: true,
        product: { select: { name: true } },
      },
    });
    const ids = [...new Set(rows.map((r) => r.productId))];
    const [prices, sales, receipts] = await Promise.all([
      tx.productPrice.findMany({
        where: { organizationId, productId: { in: ids } },
        select: { productId: true, unitPrice: true, effectiveFrom: true, createdAt: true },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      }),
      tx.productSale.findMany({
        where: { organizationId, productId: { in: ids } },
        select: { productId: true, salePrice: true, startsAt: true, endsAt: true, createdAt: true },
        orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      }),
      tx.stockMovement.findMany({
        where: {
          organizationId,
          productId: { in: ids },
          kind: 'receive',
          unitCost: { not: null },
          createdAt: { lt: zonedToUtc(addDays(to, 1), '00:00', tz) },
        },
        select: { productId: true, unitCost: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    // What the store last paid for one item before the moment it was sold.
    const costAt = (productId: string, at: Date): number | null =>
      receipts.find((r) => r.productId === productId && r.createdAt <= at)?.unitCost ?? null;
    const priceAt = (productId: string, at: Date): number | null => {
      const sale = sales.find(
        (s) => s.productId === productId && s.startsAt <= at && (!s.endsAt || s.endsAt > at),
      );
      if (sale) return sale.salePrice;
      const price = prices.find((p) => p.productId === productId && p.effectiveFrom <= at);
      return price?.unitPrice ?? null;
    };
    return rows.map((r) => {
      const units = -r.quantity;
      // A price charged at the till (a scale label) comes before the shelf price.
      const price = r.unitPrice ?? priceAt(r.productId, r.createdAt);
      const unitCost = costAt(r.productId, r.createdAt);
      const value = price === null ? null : price * units;
      const cost = unitCost === null ? null : unitCost * units;
      return {
        productId: r.productId,
        name: r.product.name,
        date: localDate(tz, r.createdAt),
        units,
        value,
        cost,
        profit: value === null || cost === null ? null : value - vatIn(value) - cost,
      };
    });
  }
}
