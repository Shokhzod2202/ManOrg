import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, dateRange, localDate, localTime, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { type Prisma } from '../generated/prisma/client';
import { parseSaleTime } from './sale-time';
import {
  type RedateSalesInput,
  type SaleEntriesQuery,
  type SalesBreakdownQuery,
  type SalesReportQuery,
} from './sales.schemas';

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

/** Every month ("YYYY-MM") from the month of `from` to the month of `to`. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number) as [number, number];
  const end = to.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > end) break;
    out.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** Longest ranges: a year by hour, day or product; five years by month. */
const MAX_DAYS = { hour: 366, day: 366, product: 366, month: 1830 } as const;

/** Moves made by the store app for a client purchase keep the server's time; they are not moved. */
export const FIXED_REFS = new Set(['client_purchase', 'client_purchase_refund']);

export interface SoldRow {
  movementId: string;
  productId: string;
  name: string;
  /** The moment it counts as sold. */
  at: Date;
  date: string;
  /** Local hour 0 to 23, or null when only the day is known. */
  hour: number | null;
  units: number;
  value: number | null;
  cost: number | null;
  profit: number | null;
}

type Movement = {
  occurredAt: Date | null;
  createdAt: Date;
};
/** When a movement counts as having happened. */
export const happenedAt = (m: Movement): Date => m.occurredAt ?? m.createdAt;

/** Prisma filter: movements that happened (by occurredAt, else createdAt) in [gte, lt). */
function happenedBetween(gte: Date, lt: Date): Prisma.StockMovementWhereInput {
  return {
    OR: [{ occurredAt: { gte, lt } }, { occurredAt: null, createdAt: { gte, lt } }],
  };
}

/**
 * Decided 2026-12-09 (owner): a store's sales. Built on the "Sold" stock movements; each sale is
 * valued at the price it was charged (a scale label, a POS import), else the item's price at the
 * moment it was sold (a running sale price first, else the price then in effect). Items sold
 * without a price count in units but not in money. Profit is the price without VAT minus what the
 * store last paid for the item before the sale; sales with no known bought price are left out.
 *
 * Decided 2026-12-10 (owner): a sale counts at the time it really happened (`occurredAt`, set when
 * it is recorded for an earlier time or moved), else when it was recorded. Reports by hour, day,
 * month and product over any range.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  report(user: AuthUser, org: OrgContext, q: SalesReportQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const tz = await this.timezone(tx, org.organizationId);
      const today = localDate(tz);
      const { current, previous } = periodRanges(q.period, today);
      // The bars: the last 7 days, or each day of the month so far.
      const chart: Range = q.period === 'month' ? current : { from: addDays(today, -6), to: today };
      const earliest = [previous.from, chart.from].sort()[0]!;
      const sold = await this.sold(tx, org.organizationId, tz, earliest, today);

      const within = (r: Range) => sold.filter((s) => s.date >= r.from && s.date <= r.to);
      const now = within(current);
      return {
        period: q.period,
        from: current.from,
        to: current.to,
        ...totals(now),
        ...detail(now),
        previous: { from: previous.from, to: previous.to, ...totals(within(previous)) },
        days: dateRange(chart.from, chart.to).map((date) => ({
          date,
          ...totals(sold.filter((s) => s.date === date)),
        })),
        products: byProduct(now).slice(0, 5),
      };
    });
  }

  /** Sales over a range by hour of the day, by day, by month or by product. */
  breakdown(user: AuthUser, org: OrgContext, q: SalesBreakdownQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const tz = await this.timezone(tx, org.organizationId);
      const today = localDate(tz);
      const to = q.to ?? today;
      const from =
        q.from ??
        (q.by === 'month'
          ? `${addDays(`${to.slice(0, 8)}01`, -334).slice(0, 8)}01`
          : addDays(to, -29));
      const days = dateRange(from, to).length;
      if (days > MAX_DAYS[q.by]) {
        throw Errors.validation({
          from: [`At most ${MAX_DAYS[q.by]} days at a time for this report.`],
        });
      }
      let sold = await this.sold(tx, org.organizationId, tz, from, to);
      if (q.productId) sold = sold.filter((s) => s.productId === q.productId);
      const base = {
        by: q.by,
        from,
        to,
        productId: q.productId ?? null,
        ...totals(sold),
        ...detail(sold),
      };
      if (q.by === 'product') {
        const all = totals(sold).total;
        return {
          ...base,
          rows: byProduct(sold).map((p) => ({
            ...p,
            key: p.productId,
            label: p.name,
            share: all > 0 ? Math.round((p.total / all) * 1000) / 10 : 0,
          })),
        };
      }
      if (q.by === 'hour') {
        const known = sold.filter((s) => s.hour !== null);
        const unknown = sold.filter((s) => s.hour === null);
        return {
          ...base,
          timeUnknown: totals(unknown),
          rows: Array.from({ length: 24 }, (_, h) => ({
            key: String(h).padStart(2, '0'),
            label: `${String(h).padStart(2, '0')}:00`,
            ...totals(known.filter((s) => s.hour === h)),
          })),
        };
      }
      if (q.by === 'month') {
        return {
          ...base,
          rows: monthRange(from, to).map((m) => ({
            key: m,
            label: m,
            ...totals(sold.filter((s) => s.date.startsWith(m))),
          })),
        };
      }
      return {
        ...base,
        rows: dateRange(from, to).map((d) => ({
          key: d,
          label: d,
          ...totals(sold.filter((s) => s.date === d)),
        })),
      };
    });
  }

  /**
   * What was recorded as sold or written off on a day, one entry per stock-out or import, so a
   * person or an AI can see what landed on the wrong day and move it (redate).
   */
  entries(user: AuthUser, org: OrgContext, q: SaleEntriesQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const tz = await this.timezone(tx, org.organizationId);
      const day = q.soldOn ?? q.recordedOn ?? localDate(tz);
      const gte = zonedToUtc(day, '00:00', tz);
      const lt = zonedToUtc(addDays(day, 1), '00:00', tz);
      const rows = await tx.stockMovement.findMany({
        where: {
          organizationId: org.organizationId,
          kind: { in: ['sale', 'waste'] },
          ...(q.soldOn ? happenedBetween(gte, lt) : { createdAt: { gte, lt } }),
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          kind: true,
          quantity: true,
          refType: true,
          refId: true,
          actorId: true,
          createdAt: true,
          occurredAt: true,
          occurredTimeKnown: true,
          product: { select: { name: true } },
        },
      });
      const groups = new Map<string, typeof rows>();
      // Sales recorded before entries had references: one stock-out is the lines one person
      // recorded within a couple of seconds of each other.
      const open = new Map<string, typeof rows>();
      for (const r of rows) {
        if (r.refType && r.refId) {
          const key = `${r.refType}:${r.refId}`;
          groups.set(key, [...(groups.get(key) ?? []), r]);
          continue;
        }
        const run = open.get(r.actorId);
        const last = run?.at(-1);
        if (run && last && r.createdAt.getTime() - last.createdAt.getTime() <= LEGACY_GAP_MS) {
          run.push(r);
        } else open.set(r.actorId, [r]);
        if (!run || open.get(r.actorId) !== run) groups.set(`legacy:${r.id}`, open.get(r.actorId)!);
      }
      for (const [key, ms] of [...groups.entries()]) {
        if (!key.startsWith('legacy:')) continue;
        groups.delete(key);
        groups.set(legacyKey(ms), ms);
      }
      const actors = await tx.user.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } },
        select: { id: true, name: true },
      });
      return {
        day,
        by: q.soldOn ? 'sold' : 'recorded',
        entries: [...groups.entries()]
          .sort((a, b) => a[1][0]!.createdAt.getTime() - b[1][0]!.createdAt.getTime())
          .map(([entryId, ms]) => {
            const first = ms[0]!;
            const times = ms.map((m) => happenedAt(m).getTime());
            const units = new Map<string, number>();
            for (const m of ms)
              units.set(m.product.name, (units.get(m.product.name) ?? 0) - m.quantity);
            return {
              entryId,
              kind: first.kind,
              source: first.refType ?? 'stock_out',
              movable: !FIXED_REFS.has(first.refType ?? ''),
              recordedAt: first.createdAt,
              recordedBy: actors.find((a) => a.id === first.actorId)?.name ?? null,
              soldFrom: new Date(Math.min(...times)),
              soldTo: new Date(Math.max(...times)),
              timeKnown: ms.every((m) => m.occurredTimeKnown),
              lines: units.size,
              units: [...units.values()].reduce((n, u) => n + u, 0),
              products: [...units.entries()].map(([name, u]) => ({ name, units: u })),
              movementIds: ms.map((m) => m.id),
            };
          }),
      };
    });
  }

  /**
   * Moves sales to the time they really happened (decided 2026-12-10, owner: an import that landed
   * on the wrong day). Stock does not change and nothing is deleted; only the sale's time moves.
   * Audited with every movement's old time, so it can be put back.
   */
  redate(user: AuthUser, org: OrgContext, input: RedateSalesInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const tz = await this.timezone(tx, org.organizationId);
      const time = parseSaleTime(input.soldAt, tz);
      if ('error' in time) throw Errors.validation({ soldAt: [time.error] });
      const where: Prisma.StockMovementWhereInput[] = [];
      if (input.movementIds?.length) where.push({ id: { in: input.movementIds } });
      for (const e of input.entryIds ?? []) {
        const w = entryWhere(e);
        if (!w) throw Errors.validation({ entryIds: [`Unknown entry ${e}.`] });
        where.push(w);
      }
      const rows = await tx.stockMovement.findMany({
        where: { organizationId: org.organizationId, kind: { in: ['sale', 'waste'] }, OR: where },
        select: {
          id: true,
          refType: true,
          createdAt: true,
          occurredAt: true,
          occurredTimeKnown: true,
        },
      });
      if (!rows.length) throw Errors.notFound('Sales');
      if (input.movementIds?.some((id) => !rows.find((r) => r.id === id))) {
        throw Errors.validation({
          movementIds: ['Some are not sales or write-offs of this store.'],
        });
      }
      if (rows.some((r) => FIXED_REFS.has(r.refType ?? ''))) {
        throw Errors.validation({
          entryIds: ['Purchases made in the client app keep their time and cannot be moved.'],
        });
      }
      // The old times, grouped, so the audit row can put every movement back.
      const previous = new Map<string, { at: string; timeKnown: boolean; ids: string[] }>();
      for (const r of rows) {
        const at = happenedAt(r).toISOString();
        const key = `${at}|${r.occurredTimeKnown}`;
        const g = previous.get(key) ?? { at, timeKnown: r.occurredTimeKnown, ids: [] };
        g.ids.push(r.id);
        previous.set(key, g);
      }
      const moved = await tx.stockMovement.updateMany({
        where: { organizationId: org.organizationId, id: { in: rows.map((r) => r.id) } },
        data: { occurredAt: time.at, occurredTimeKnown: time.timeKnown },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'sales.redate',
        entity: 'stock_movement',
        entityId: rows[0]!.id,
        before: { movements: [...previous.values()] } as unknown as Prisma.InputJsonObject,
        after: {
          soldAt: time.at.toISOString(),
          timeKnown: time.timeKnown,
          count: moved.count,
          reason: input.reason,
          entryIds: input.entryIds ?? [],
        },
      });
      return {
        moved: moved.count,
        soldAt: time.at,
        soldOn: localDate(tz, time.at),
        timeKnown: time.timeKnown,
      };
    });
  }

  private async timezone(tx: Tx, organizationId: string) {
    const o = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { timezone: true },
    });
    return o?.timezone ?? 'Asia/Seoul';
  }

  /** Every sale from `from` to `to` (local days, by when it happened), valued. */
  private async sold(
    tx: Tx,
    organizationId: string,
    tz: string,
    from: string,
    to: string,
  ): Promise<SoldRow[]> {
    const end = zonedToUtc(addDays(to, 1), '00:00', tz);
    const rows = await tx.stockMovement.findMany({
      where: {
        organizationId,
        kind: 'sale',
        ...happenedBetween(zonedToUtc(from, '00:00', tz), end),
      },
      select: {
        id: true,
        productId: true,
        quantity: true,
        createdAt: true,
        occurredAt: true,
        occurredTimeKnown: true,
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
          createdAt: { lt: end },
        },
        select: { productId: true, unitCost: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    // Per product, newest first, so a year of sales does not search every price for every row.
    const group = <T extends { productId: string }>(list: T[]) => {
      const m = new Map<string, T[]>();
      for (const x of list) m.set(x.productId, [...(m.get(x.productId) ?? []), x]);
      return m;
    };
    const priceBy = group(prices);
    const saleBy = group(sales);
    const receiptBy = group(receipts);
    // What the store last paid for one item before the moment it was sold.
    // Decided 2026-12-10: a sale older than every record (history brought in from the POS) uses
    // the first price and the first bought price on record.
    const costAt = (productId: string, at: Date): number | null => {
      const list = receiptBy.get(productId);
      return (list?.find((r) => r.createdAt <= at) ?? list?.at(-1))?.unitCost ?? null;
    };
    const priceAt = (productId: string, at: Date): number | null => {
      const sale = saleBy
        .get(productId)
        ?.find((s) => s.startsAt <= at && (!s.endsAt || s.endsAt > at));
      if (sale) return sale.salePrice;
      const list = priceBy.get(productId);
      return (list?.find((p) => p.effectiveFrom <= at) ?? list?.at(-1))?.unitPrice ?? null;
    };
    return rows.map((r) => {
      const at = happenedAt(r);
      // Decided 2026-12-15: `quantity` is the full amount sold, including units that were not
      // on the shelf (`short_quantity`). Those short units stay in the sale, so revenue and
      // COGS do not change: the short part is costed at the same last known unit cost. The
      // short is a shelf problem (needs a count), not a smaller sale. A refund movement is
      // the full amount too, so a refunded sale still nets to zero here.
      const units = -r.quantity;
      // A price charged at the till (a scale label, a POS import) comes before the shelf price.
      const price = r.unitPrice ?? priceAt(r.productId, at);
      const unitCost = costAt(r.productId, at);
      const value = price === null ? null : price * units;
      const cost = unitCost === null ? null : unitCost * units;
      return {
        movementId: r.id,
        productId: r.productId,
        name: r.product.name,
        at,
        date: localDate(tz, at),
        hour: r.occurredTimeKnown ? Number(localTime(tz, at).slice(0, 2)) : null,
        units,
        value,
        cost,
        profit: value === null || cost === null ? null : value - vatIn(value) - cost,
      };
    });
  }
}

function totals(rows: SoldRow[]) {
  return {
    total: rows.reduce((n, s) => n + (s.value ?? 0), 0),
    units: rows.reduce((n, s) => n + s.units, 0),
    profit: rows.reduce((n, s) => n + (s.profit ?? 0), 0),
  };
}

/** What profit is worked out from: sales with both a price and a bought price. */
function detail(rows: SoldRow[]) {
  const costed = rows.filter((s) => s.profit !== null);
  return {
    unpricedUnits: rows.filter((s) => s.value === null).reduce((n, s) => n + s.units, 0),
    vat: costed.reduce((n, s) => n + vatIn(s.value!), 0),
    cost: costed.reduce((n, s) => n + s.cost!, 0),
    costedTotal: costed.reduce((n, s) => n + s.value!, 0),
    uncostedUnits: rows
      .filter((s) => s.value !== null && s.cost === null)
      .reduce((n, s) => n + s.units, 0),
  };
}

/**
 * Decided 2026-12-30: the margin, as a percent of what the sales brought in (VAT included), like
 * the profit line on Today. Null when no sale of it has both a price and a bought price.
 */
export function marginOf(profit: number, costedTotal: number): number | null {
  return costedTotal > 0 ? Math.round((profit / costedTotal) * 1000) / 10 : null;
}

function byProduct(rows: SoldRow[]) {
  const map = new Map<
    string,
    {
      productId: string;
      name: string;
      units: number;
      total: number;
      profit: number;
      costedTotal: number;
    }
  >();
  for (const s of rows) {
    const p = map.get(s.productId) ?? {
      productId: s.productId,
      name: s.name,
      units: 0,
      total: 0,
      profit: 0,
      costedTotal: 0,
    };
    p.units += s.units;
    p.total += s.value ?? 0;
    p.profit += s.profit ?? 0;
    if (s.profit !== null) p.costedTotal += s.value!;
    map.set(s.productId, p);
  }
  return [...map.values()]
    .map((p) => ({ ...p, margin: marginOf(p.profit, p.costedTotal) }))
    .sort((a, b) => b.total - a.total || b.units - a.units || a.name.localeCompare(b.name));
}

/** Lines of one old stock-out (no reference) are at most this far apart. */
const LEGACY_GAP_MS = 2000;

/**
 * An entry is one stock-out or import: its reference when it has one, else (sales recorded before
 * entries had references) who recorded it and the first and last moment of its lines.
 */
function legacyKey(ms: { createdAt: Date; actorId: string }[]): string {
  return `at:${ms[0]!.createdAt.toISOString()}~${ms.at(-1)!.createdAt.toISOString()}:${ms[0]!.actorId}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function entryWhere(id: string): Prisma.StockMovementWhereInput | null {
  const at = /^at:(\d{4}-\d{2}-\d{2}T[\d:.]+Z)~(\d{4}-\d{2}-\d{2}T[\d:.]+Z):(.+)$/.exec(id);
  if (at) {
    const first = new Date(at[1]!);
    const last = new Date(at[2]!);
    if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime()) || !UUID.test(at[3]!))
      return null;
    return { refId: null, createdAt: { gte: first, lte: last }, actorId: at[3]! };
  }
  const ref = /^([a-z_]+):(.+)$/.exec(id);
  if (ref && UUID.test(ref[2]!)) return { refType: ref[1]!, refId: ref[2]! };
  return null;
}
