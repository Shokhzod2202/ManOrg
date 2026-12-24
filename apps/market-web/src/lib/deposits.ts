import { mark } from './mark';

/**
 * Decided 2026-12-13 (owner, issue #51): More → Transfer History, every real bank deposit of one
 * Seoul day. The server leaves out "Not a deposit"; the screen checks again so it never shows.
 */

export type DepositResult = 'approved' | 'ambiguous' | 'unmatched' | 'disabled' | 'unparsed';

export interface Deposit {
  id: string;
  receivedAt: string;
  amount: number | null;
  depositor: string | null;
  result: DepositResult | string;
  matchKind: 'exact' | 'truncated' | 'partial' | 'name_mismatch' | 'by_hand' | null;
  matchLevel: 'low' | 'normal' | 'high' | null;
  matchScore: number | null;
  amountDiffers: boolean;
  matched: {
    kind: 'purchase' | 'coupon';
    id: string;
    receiptNo: string;
    clientName: string | null;
  } | null;
}

export interface DepositSummary {
  count: number;
  totalAmount: number;
  matched: number;
  noMatch: number;
  needsPerson: number;
  autoConfirmOff: number;
}

export interface DepositDay {
  date: string;
  summary: DepositSummary;
  items: Deposit[];
  nextCursor: string | null;
}

/** A real deposit: anything with an amount that was not read as "Not a deposit". */
export function isDeposit(d: Pick<Deposit, 'result' | 'amount'>): boolean {
  return d.result !== 'unparsed' && d.amount !== null;
}

/** YYYY-MM-DD plus n days, read as a calendar date. */
export function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today at most: the date box and the arrows never go into the future. */
export function clampDay(day: string, today: string): string {
  return day > today ? today : day;
}

/** The status pill: its words and its colour class. */
export function depositStatus(d: Pick<Deposit, 'result'>): { label: string; tone: string } {
  if (d.result === 'approved') return { label: mark('Matched'), tone: 'ok' };
  if (d.result === 'ambiguous') return { label: mark('Needs a person'), tone: 'warn' };
  if (d.result === 'disabled') return { label: mark('Auto-confirm was off'), tone: 'grey' };
  return { label: mark('No matching transfer'), tone: 'bad' };
}

export const MATCH_KIND: Record<string, string> = {
  exact: mark('Exact name'),
  truncated: mark('Cut-off name'),
  partial: mark('Partial name'),
  name_mismatch: mark('Name differs'),
  by_hand: mark('Approved by a person'),
};

export const MATCH_LEVEL: Record<string, string> = {
  low: mark('Low'),
  normal: mark('Normal'),
  high: mark('High'),
};
