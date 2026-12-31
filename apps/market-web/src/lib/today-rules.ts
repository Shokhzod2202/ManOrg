import { mark } from './mark';
import type { StockStatus } from './stock-lists';

/**
 * What Today adds up: a store's sales and a distributor's four tiles. Shared with the phone app,
 * so both always show the same figures.
 */
export type SalesPeriod = 'today' | 'week' | 'month';
interface Sum {
  total: number;
  units: number;
  profit: number;
}
export interface SalesReport extends Sum {
  period: SalesPeriod;
  from: string;
  to: string;
  unpricedUnits: number;
  vat: number;
  cost: number;
  costedTotal: number;
  uncostedUnits: number;
  previous: Sum & { from: string; to: string };
  days: (Sum & { date: string })[];
  products: (Sum & { productId: string; name: string })[];
}
/** What sold on one day (GET /market/sales/breakdown?by=product). */
export interface SalesDay {
  total: number;
  units: number;
  rows: (Sum & { key: string; label: string })[];
}

export const SALES_PERIODS: [SalesPeriod, string][] = [
  ['today', mark('Today')],
  ['week', mark('7 days')],
  ['month', mark('This month')],
];
export const SALES_AGAINST: Record<SalesPeriod, string> = {
  today: mark('yesterday'),
  week: mark('the 7 days before'),
  month: mark('the same days last month'),
};

export const noSales = (r: SalesReport): boolean =>
  r.units === 0 && r.previous.units === 0 && !r.days.some((d) => d.units);

/** By how much a sum grew, in whole percent; null when there is nothing to compare with. */
export const changePct = (now: number, before: number): number | null =>
  before > 0 ? Math.round(((now - before) / before) * 100) : null;

/** Which days have a name under their bar: all in a week, every fifth in a month. */
export const dayNamed = (i: number, last: number, lit: number, month: boolean): boolean =>
  !month || i === lit || i === last || i === 0 || (i + 1) % 5 === 0;

/* A distributor's tiles (decided 2026-12-11, owner). */

export interface TodayDelivery {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: string;
  totalValue?: number | null;
  lines: unknown[];
}
export const DELIVERY_STATUS: Record<string, [string, 'grey' | 'warn' | 'ok' | 'bad']> = {
  not_started: [mark('Not delivered yet'), 'grey'],
  draft: [mark('Being delivered'), 'warn'],
  completed: [mark('To approve'), 'warn'],
  confirmed: [mark('Confirmed'), 'ok'],
  change_requested: [mark('Change asked'), 'bad'],
};
export const isOut = (d: { status: string }): boolean =>
  d.status === 'completed' || d.status === 'confirmed';

/** Charged deliveries, as in money (F-001): completed, confirmed or with a correction asked. */
const VALUED = new Set(['completed', 'confirmed', 'change_requested']);

/** What was delivered on each of `days`, against the days before them, and the best stores. */
export function salesOf(deliveries: TodayDelivery[], days: string[]) {
  const valued = deliveries
    .filter((x) => x.id && VALUED.has(x.status))
    .map((x) => ({ store: x.contractor.name, value: x.totalValue ?? 0, day: day(x) }));
  const add = (list: { value: number }[]) => list.reduce((s, x) => s + x.value, 0);
  const perDay = days.map((d) => add(valued.filter((x) => x.day === d)));
  const now = perDay.reduce((s, n) => s + n, 0);
  const byStore = new Map<string, number>();
  for (const x of valued)
    if (x.day >= days[0]!) byStore.set(x.store, (byStore.get(x.store) ?? 0) + x.value);
  return {
    perDay,
    now,
    change: changePct(now, add(valued.filter((x) => x.day < days[0]!))),
    stores: [...byStore].sort((a, b) => b[1] - a[1]).slice(0, 5),
  };
}
const day = (x: { deliveryDate: string }) => x.deliveryDate.slice(0, 10);

/** The stock in three parts, and what it is worth: at bought prices, or at shelf prices. */
export function stockTile(sum: StockStatus['summary']) {
  const parts: { label: string; n: number; tone: 'ok' | 'warn' | 'bad' }[] = [
    { label: mark('In stock'), n: Math.max(0, sum.inStock - sum.low), tone: 'ok' },
    { label: mark('Running out'), n: sum.low, tone: 'warn' },
    { label: mark('Out of stock'), n: sum.out, tone: 'bad' },
  ];
  return {
    parts,
    worth: (sum.valueAtCost ?? 0) || (sum.valueAtPrice ?? 0),
    atShelf: Boolean(!sum.valueAtCost && sum.valueAtPrice),
  };
}
