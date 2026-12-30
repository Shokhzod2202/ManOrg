import { mark } from './mark';

/**
 * What the Stock lists hold and which item is on which list (GET /market/stock/status). Shared with
 * the phone app, so both always show the same lists.
 */
export type StockState = 'out' | 'low' | 'ok' | 'not_selling' | 'not_stocked' | 'stopped';
export type StockFilter =
  'all' | 'to_order' | 'low' | 'out' | 'expiring' | 'not_selling' | 'needs_count' | 'stopped';
export interface StatusItem {
  productId: string;
  name: string;
  productCode: string | null;
  onHand: number;
  state: StockState;
  soldLast: number;
  perDay: number;
  daysLeft: number | null;
  suggest: number;
  caseQuantity: number | null;
  suggestBoxes: number | null;
  expired: boolean;
  expiringSoon: boolean;
}
export interface StockStatus {
  cover: number;
  lowDays: number;
  salesDays: number;
  money: boolean;
  summary: {
    products: number;
    inStock: number;
    units: number;
    valueAtCost: number | null;
    valueAtPrice: number | null;
    uncostedUnits: number | null;
    unpricedUnits: number | null;
    out: number;
    low: number;
    notSelling: number;
    toOrder: number;
    expiring: number;
    expired: number;
    neverStocked: boolean;
  };
  items: StatusItem[];
}

/** Which rows a filter keeps. Needs count is on the stock row, not the pace status. */
export function keeps(f: StockFilter, s: StatusItem | undefined): boolean {
  if (f === 'all' || f === 'needs_count') return true;
  if (!s) return false;
  if (f === 'to_order') return s.suggest > 0;
  if (f === 'expiring') return s.expiringSoon || s.expired;
  return s.state === f;
}

/** A stock row under the current filter. Needs count ignores the pace tiles. */
export function rowMatchesFilter(
  filter: StockFilter,
  needsCount: boolean,
  status: StatusItem | undefined,
): boolean {
  if (filter === 'needs_count') return needsCount;
  return keeps(filter, status);
}

/**
 * Decided 2026-12-29 (owner): what the store stopped selling is out of every list but its own. It
 * still shows when searched for, and as expiring while some is on the shelf. An item just stopped
 * or started (`justChanged`) stays where it was tapped, so a slip can be undone in place.
 */
export function showsInList(
  filter: StockFilter,
  row: { stopped: boolean; needsCount: boolean; justChanged: boolean; searching: boolean },
  status: StatusItem | undefined,
): boolean {
  if (row.justChanged) return true;
  if (filter === 'stopped') return row.stopped;
  if (row.stopped && filter === 'all') return row.searching;
  if (row.stopped && filter !== 'expiring') return false;
  return rowMatchesFilter(filter, row.needsCount, status);
}

/** The tiles above the list, in this order. */
export const STOCK_TILES: [StockFilter, label: string, tone: 'ok' | 'warn' | 'bad' | 'grey'][] = [
  ['to_order', mark('To order'), 'ok'],
  ['low', mark('Running out'), 'warn'],
  ['out', mark('Out of stock'), 'bad'],
  ['expiring', mark('Expiring'), 'warn'],
  ['not_selling', mark('Not selling'), 'grey'],
];
/** What a tile's number says. */
export const tileCount = (f: StockFilter, s: StockStatus['summary']): number =>
  ({
    all: s.products,
    to_order: s.toOrder,
    low: s.low,
    out: s.out,
    expiring: s.expiring,
    not_selling: s.notSelling,
    needs_count: 0,
    stopped: 0,
  })[f];

/** How long an order should last. */
export const COVERS: [number, string][] = [
  [7, mark('1 week')],
  [14, mark('2 weeks')],
  [28, mark('4 weeks')],
];
