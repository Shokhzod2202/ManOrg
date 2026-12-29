import { Injectable } from '@nestjs/common';
import { type AuthUser, dbContext, type OrgContext, orgCan } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { nearExpiryWindow } from './near-expiry';
import { type StockStatusQuery } from './sales.schemas';

/** Sales over this many days set how fast each item sells. */
export const SALES_DAYS = 28;
/** An item with fewer days of stock left than this is running out. */
export const LOW_DAYS = 7;
/** With less sales history than this, the average still uses at least this many days. */
const MIN_DAYS = 7;

export type StockState = 'out' | 'low' | 'ok' | 'not_selling' | 'not_stocked' | 'stopped';

type Row = {
  state: StockState;
  suggest: number;
  onHand: number;
  expiringSoon: boolean;
  expired: boolean;
};
const ONLY: Record<NonNullable<StockStatusQuery['only']>, (i: Row) => boolean> = {
  to_order: (i) => i.suggest > 0,
  out: (i) => i.state === 'out',
  low: (i) => i.state === 'low',
  not_selling: (i) => i.state === 'not_selling',
  stopped: (i) => i.state === 'stopped',
  in_stock: (i) => i.onHand > 0,
  expiring: (i) => i.expiringSoon || i.expired,
};

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Decided 2026-12-10 (owner: "How much worth products do I have? Which items are running out,
 * what should we order?"). Built on stock lots and stock movements, the first forecast of
 * docs/store/DESIGN.md section 7.5:
 * - How fast an item sells: its sales (and deliveries out, for a distributor) over the last 28
 *   days, by when they happened, per day. When the store's sales history is shorter (e.g. POS
 *   sales brought in for 10 days), it is divided by the days since the first sale, at least 7.
 * - Running out: fewer than 7 days left at that pace. Out: none left of an item that sells or was
 *   stocked before. Not selling: in stock, no sales in 28 days.
 * - Stopped (decided 2026-12-29, owner): the store no longer sells it. It is in none of the lists
 *   above and never suggested; what is left on the shelf still counts as stock and as expiring.
 * - To order: enough for `cover` days (default 14) minus what is on hand, in boxes when the item
 *   has a box size.
 * - Worth: on hand × what the store last paid (cost), and × today's shelf price. Money is shown
 *   only to people who may see sales (market.sales.read); others see units.
 */
@Injectable()
export class StockStatusService {
  constructor(private readonly db: DatabaseService) {}

  status(user: AuthUser, org: OrgContext, q: StockStatusQuery) {
    const money = orgCan(org, 'market.sales.read');
    return this.db.run(dbContext(user, org), async (tx) => {
      const organizationId = org.organizationId;
      const o = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { timezone: true, nearExpiryDays: true },
      });
      const tz = o.timezone;
      const today = localDate(tz);
      const now = new Date();
      const since = zonedToUtc(addDays(today, -(SALES_DAYS - 1)), '00:00', tz);
      // The Expiring tile uses the same window as the Near expiry list (default 7).
      const expiringBy = addDays(today, nearExpiryWindow(o.nearExpiryDays));

      const [products, outflow, firstSale, stocked, prices, sales, receipts] = await Promise.all([
        tx.product.findMany({
          where: { organizationId, deletedAt: null },
          orderBy: [{ name: 'asc' }],
          select: {
            id: true,
            name: true,
            productCode: true,
            caseQuantity: true,
            sellingStoppedAt: true,
            stockLots: {
              where: { quantity: { not: 0 } },
              select: { quantity: true, expiresOn: true },
            },
          },
        }),
        tx.stockMovement.findMany({
          where: {
            organizationId,
            kind: { in: ['sale', 'delivery_out'] },
            OR: [{ occurredAt: { gte: since } }, { occurredAt: null, createdAt: { gte: since } }],
          },
          select: { productId: true, quantity: true, occurredAt: true, createdAt: true },
        }),
        // The first sale that happened: back-dated ones by their sale time, others by recording.
        Promise.all([
          tx.stockMovement.findFirst({
            where: {
              organizationId,
              kind: { in: ['sale', 'delivery_out'] },
              occurredAt: { not: null },
            },
            orderBy: { occurredAt: 'asc' },
            select: { occurredAt: true },
          }),
          tx.stockMovement.findFirst({
            where: { organizationId, kind: { in: ['sale', 'delivery_out'] }, occurredAt: null },
            orderBy: { createdAt: 'asc' },
            select: { createdAt: true },
          }),
        ]).then(
          ([a, b]) =>
            [a?.occurredAt, b?.createdAt]
              .filter((d): d is Date => !!d)
              .sort((x, y) => x.getTime() - y.getTime())[0],
        ),
        tx.stockMovement.groupBy({
          by: ['productId'],
          where: { organizationId, kind: { in: ['receive', 'count', 'adjust', 'transfer_in'] } },
          _count: { _all: true },
        }),
        money
          ? tx.productPrice.findMany({
              where: { organizationId, effectiveFrom: { lte: now } },
              select: { productId: true, unitPrice: true },
              orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
            })
          : [],
        money
          ? tx.productSale.findMany({
              where: {
                organizationId,
                startsAt: { lte: now },
                OR: [{ endsAt: null }, { endsAt: { gt: now } }],
              },
              select: { productId: true, salePrice: true },
              orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
            })
          : [],
        money
          ? tx.stockMovement.findMany({
              where: { organizationId, kind: 'receive', unitCost: { not: null } },
              select: { productId: true, unitCost: true },
              orderBy: { createdAt: 'desc' },
            })
          : [],
      ]);

      // The newest of each: today's price (a running sale first) and the last bought price.
      const first = <T extends { productId: string }, V>(list: T[], get: (x: T) => V) => {
        const m = new Map<string, V>();
        for (const x of list) if (!m.has(x.productId)) m.set(x.productId, get(x));
        return m;
      };
      const saleNow = first(sales, (s) => s.salePrice);
      const priceNow = first(prices, (p) => p.unitPrice);
      const lastCost = first(receipts, (r) => r.unitCost!);
      const everStocked = new Set(stocked.map((s) => s.productId));

      // Days of history behind the averages.
      const started = firstSale ?? now;
      const historyDays = Math.ceil((now.getTime() - started.getTime()) / 86_400_000);
      const days = Math.min(SALES_DAYS, Math.max(MIN_DAYS, historyDays));
      const sold = new Map<string, number>();
      for (const m of outflow) sold.set(m.productId, (sold.get(m.productId) ?? 0) - m.quantity);

      const items = products.map((p) => {
        const onHand = p.stockLots.reduce((n, l) => n + l.quantity, 0);
        const units = sold.get(p.id) ?? 0;
        const perDay = units / days;
        const daysLeft = perDay > 0 ? Math.max(0, Math.floor(onHand / perDay)) : null;
        const state: StockState = p.sellingStoppedAt
          ? 'stopped'
          : onHand <= 0
            ? units > 0 || everStocked.has(p.id)
              ? 'out'
              : 'not_stocked'
            : units === 0
              ? 'not_selling'
              : daysLeft! < LOW_DAYS
                ? 'low'
                : 'ok';
        const need =
          perDay > 0 ? Math.max(0, Math.ceil(perDay * q.cover - Math.max(0, onHand))) : 0;
        const suggest = state === 'out' || state === 'low' ? need : 0;
        const boxes = suggest && p.caseQuantity ? Math.ceil(suggest / p.caseQuantity) : null;
        const dated = p.stockLots
          .filter((l) => l.quantity > 0 && l.expiresOn)
          .map((l) => iso(l.expiresOn)!)
          .sort();
        const price = money ? (saleNow.get(p.id) ?? priceNow.get(p.id) ?? null) : null;
        const cost = money ? (lastCost.get(p.id) ?? null) : null;
        const held = Math.max(0, onHand);
        return {
          productId: p.id,
          name: p.name,
          productCode: p.productCode,
          onHand,
          state,
          soldLast: units,
          perDay: Math.round(perDay * 10) / 10,
          daysLeft,
          suggest,
          caseQuantity: p.caseQuantity,
          suggestBoxes: boxes,
          nearestExpiry: dated[0] ?? null,
          expired: dated.some((d) => d < today),
          expiringSoon: dated.some((d) => d >= today && d <= expiringBy),
          price,
          cost,
          valueAtPrice: price === null ? null : price * held,
          valueAtCost: cost === null ? null : cost * held,
        };
      });

      const inStock = items.filter((i) => i.onHand > 0);
      const sum = (f: (i: (typeof items)[number]) => number | null) =>
        inStock.reduce((n, i) => n + (f(i) ?? 0), 0);
      const count = (s: StockState) => items.filter((i) => i.state === s).length;
      return {
        asOf: today,
        cover: q.cover,
        lowDays: LOW_DAYS,
        salesDays: days,
        money,
        summary: {
          products: items.length,
          inStock: inStock.length,
          units: sum((i) => i.onHand),
          valueAtCost: money ? sum((i) => i.valueAtCost) : null,
          valueAtPrice: money ? sum((i) => i.valueAtPrice) : null,
          uncostedUnits: money ? sum((i) => (i.cost === null ? i.onHand : 0)) : null,
          unpricedUnits: money ? sum((i) => (i.price === null ? i.onHand : 0)) : null,
          out: count('out'),
          low: count('low'),
          notSelling: count('not_selling'),
          notStocked: count('not_stocked'),
          stopped: count('stopped'),
          toOrder: items.filter((i) => i.suggest > 0).length,
          // Decided 2026-12-22 (owner: the Expiring tile showed 0 while Near expiry showed 4):
          // one number everywhere. Items with stock that expires within the window or has
          // already expired, as the Expiring filter and the Near expiry tab count them.
          // `expired` is the part of those already past their date.
          expiring: items.filter((i) => i.expiringSoon || i.expired).length,
          expired: items.filter((i) => i.expired).length,
          // Nothing was ever stocked in or counted: every number above starts from 0.
          neverStocked: everStocked.size === 0,
        },
        items: q.only ? items.filter(ONLY[q.only]) : items,
      };
    });
  }
}
