import { mark } from './mark';
import type { StatusItem, StockStatus } from './stock-lists';

/** Owner, 2027-01-01 (Stock Statistics): the numbers, prices, forecast and history of the stock. */
export interface StockDay {
  date: string;
  received: number;
  sold: number;
  /** Counts, write-offs and corrections, signed. */
  other: number;
  /** In stock at the end of the day. */
  onHand: number;
}
export interface StockHistory {
  asOf: string;
  product: { id: string; name: string } | null;
  days: StockDay[];
}
export type StatItem = StatusItem & {
  price: number | null;
  cost: number | null;
  valueAtPrice: number | null;
  valueAtCost: number | null;
};
export type Statistics = Omit<StockStatus, 'items'> & { asOf: string; items: StatItem[] };

export type StatOrder = 'first' | 'worth' | 'fast';
export const STAT_ORDERS: [StatOrder, string][] = [
  ['first', mark('Runs out first')],
  ['worth', mark('Worth most')],
  ['fast', mark('Sells most')],
];
/** The forecast looks this many days ahead. */
export const SOON: [number, string][] = [
  [7, mark('7 days')],
  [14, mark('14 days')],
  [30, mark('30 days')],
];

/** In stock and selling: the items a day can be given on which they run out. */
const runsOut = (i: StatItem) => i.onHand > 0 && i.daysLeft !== null && i.state !== 'stopped';

/** How many items run out within so many days at today's pace. */
export const soonCount = (items: StatItem[], days: number) =>
  items.filter((i) => runsOut(i) && i.daysLeft! <= days).length;

/** The day it runs out, or null when it does not sell or is not in stock. */
export function runOutDay(asOf: string, i: StatItem): string | null {
  if (!runsOut(i)) return null;
  return new Date(Date.parse(`${asOf}T00:00:00Z`) + i.daysLeft! * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/** The products in the chosen order; only what is in stock or sells. */
export function statItems(items: StatItem[], order: StatOrder, within: number | null): StatItem[] {
  const list = items.filter((i) =>
    within === null ? i.onHand > 0 || i.soldLast > 0 : runsOut(i) && i.daysLeft! <= within,
  );
  const last = Number.MAX_SAFE_INTEGER;
  const key = (i: StatItem) =>
    order === 'first'
      ? runsOut(i)
        ? i.daysLeft!
        : last
      : order === 'worth'
        ? -(i.valueAtCost ?? i.valueAtPrice ?? 0)
        : -i.soldLast;
  return list.sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name));
}

/** What came in and went out over the days shown. */
export function totals(days: StockDay[]) {
  const sum = (f: (d: StockDay) => number) => days.reduce((n, d) => n + f(d), 0);
  return { received: sum((d) => d.received), sold: sum((d) => d.sold), other: sum((d) => d.other) };
}

/**
 * The stock level as the points of a chart `w` wide and `h` high: each day's end on its own step,
 * from 0 at the bottom to the most at the top.
 */
export function levelPoints(days: StockDay[], w: number, h: number): [number, number][] {
  const max = Math.max(1, ...days.map((d) => d.onHand));
  const step = days.length > 1 ? w / (days.length - 1) : 0;
  return days.map((d, i) => [i * step, h - (d.onHand / max) * h]);
}
