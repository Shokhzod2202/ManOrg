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

/**
 * Decided 2026-12-09 (owner): a store's sales on Today. Built on the "Sold" stock movements; each
 * sale is valued at the item's price on the moment it was sold (a running sale price first, else
 * the price then in effect). Items sold without a price count in units but not in money.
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
      });
      const now = within(current);
      const byProduct = new Map<
        string,
        { productId: string; name: string; units: number; total: number }
      >();
      for (const s of now) {
        const p = byProduct.get(s.productId) ?? {
          productId: s.productId,
          name: s.name,
          units: 0,
          total: 0,
        };
        p.units += s.units;
        p.total += s.value ?? 0;
        byProduct.set(s.productId, p);
      }
      return {
        period: q.period,
        from: current.from,
        to: current.to,
        ...sum(now),
        unpricedUnits: now.filter((s) => s.value === null).reduce((n, s) => n + s.units, 0),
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
        product: { select: { name: true } },
      },
    });
    const ids = [...new Set(rows.map((r) => r.productId))];
    const [prices, sales] = await Promise.all([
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
    ]);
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
      const price = priceAt(r.productId, r.createdAt);
      return {
        productId: r.productId,
        name: r.product.name,
        date: localDate(tz, r.createdAt),
        units,
        value: price === null ? null : price * units,
      };
    });
  }
}
