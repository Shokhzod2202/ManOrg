import type { Party } from './invoice-rules';
import { mark } from './mark';
import { seoulDate } from './seoul-date';

/**
 * The money between a store and its suppliers (F-001), for the website and the phone app alike.
 * Values use delivered quantities and the price fixed on the delivery day.
 */
export interface FinanceDelivery {
  id: string;
  deliveryDate: string;
  status: string;
  totalValue: number;
  paidValue: number;
  remainingValue: number;
  lines: {
    productName: string;
    deliveredQuantity: number;
    unitPrice: number | null;
    lineValue: number | null;
  }[];
}
export interface FinanceEvent {
  kind: 'delivery' | 'payment' | 'adjustment';
  date: string;
  id: string;
  amount: number;
  status: string;
  note: string | null;
}
export interface Period {
  id: string;
  startDate: string;
  endDate: string;
  kind: 'mid_month' | 'month_end' | 'custom';
  status: 'open' | 'closed';
  openingBalance: number;
  deliveredValue: number;
  approvedPayments: number;
  adjustments: number;
  closingBalance: number;
  closedAt: string | null;
}
export interface Totals {
  deliveredValue: number;
  approvedPayments: number;
  pendingPayments: number;
  outstanding: number;
}
export interface Range {
  from: string;
  to: string;
}

export type PeriodChoice = 'period' | 'month' | 'last' | 'quarter';
const CHOICES: [PeriodChoice, string][] = [
  ['period', mark('This period')],
  ['month', mark('This month')],
  ['last', mark('Last month')],
  ['quarter', mark('3 months')],
];

/**
 * The first and last day of a month in Seoul, `back` months before this one. The whole month, so
 * a delivery dated later this month (its due day) is in it too.
 */
export function monthRange(back: number, today = seoulDate()): Range {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1 - back, 1));
  const last = new Date(Date.UTC(y, m - back, 0));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(first), to: iso(last) };
}

/** The settlement period that today falls in, if the supplier set one up. */
export function currentPeriod(items: Period[], today = seoulDate()): Period | null {
  return items.find((p) => p.startDate <= today && today <= p.endDate) ?? null;
}

/**
 * Which dates the money view covers. Smart default: the settlement period running now when the
 * supplier has one (that is the bill the store will get), otherwise this month.
 */
export function periodDates(periods: Period[] | null, chosen: PeriodChoice | null) {
  const open = periods ? currentPeriod(periods) : null;
  const picked: PeriodChoice = chosen ?? (open ? 'period' : 'month');
  const choice: PeriodChoice = picked === 'period' && !open ? 'month' : picked;
  const range: Range =
    choice === 'period' && open
      ? { from: open.startDate, to: open.endDate }
      : choice === 'last'
        ? monthRange(1)
        : choice === 'quarter'
          ? { from: monthRange(2).from, to: monthRange(0).to }
          : monthRange(0);
  return { choice, range, options: CHOICES.filter(([c]) => c !== 'period' || open) };
}

export const EVENT_STATUS: Record<string, string> = {
  pending: mark('waiting'),
  approved: mark('confirmed'),
  rejected: mark('rejected'),
  cancelled: mark('withdrawn'),
  reversed: mark('reversed'),
};

export interface Payment {
  id: string;
  provider: Party | null;
  contractor: Party | null;
  submittedAmount: number;
  note: string | null;
  proofUrl: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'reversed';
  approvedAmount: number | null;
  paymentDate: string | null;
  rejectionReason: string | null;
  /** contractor: the store sent it (with proof). provider: the supplier logged it; the store confirms it. */
  origin?: 'contractor' | 'provider';
  reversedReason?: string | null;
  allocations?: { deliveryId: string; deliveryDate: string | null; amount: number }[];
  createdAt: string;
}
export interface Balance {
  id: string;
  name: string;
  outstanding: number;
  pendingPayments: number;
}

const STATUS: Record<Payment['status'], [string, string]> = {
  pending: [mark('Waiting for supplier'), 'warn'],
  approved: [mark('Confirmed'), 'ok'],
  rejected: [mark('Rejected'), 'bad'],
  cancelled: [mark('Withdrawn'), 'grey'],
  reversed: [mark('Reversed'), 'grey'],
};

/** The status as this side sees it; a payment the supplier logged is the store's to confirm (PAY-11). */
export function payStatus(p: Payment, seller: boolean): [string, string] {
  const logged = p.origin === 'provider';
  if (p.status === 'pending') {
    if (logged)
      return seller ? [mark('Waiting for the store'), 'warn'] : [mark('Please confirm'), 'warn'];
    return seller ? [mark('To check'), 'warn'] : STATUS.pending;
  }
  if (p.status === 'rejected' && logged)
    return seller ? [mark('Store said not right'), 'bad'] : [mark('You said not right'), 'bad'];
  return STATUS[p.status];
}

/** True for a payment the supplier logged that this store still has to confirm. */
export const toConfirm = (p: Payment) => p.origin === 'provider' && p.status === 'pending';

/** A delivery with something left to pay. */
export interface Unpaid {
  id: string;
  deliveryDate: string;
  remainingValue: number;
}
/**
 * A payment pays the store's unpaid deliveries, oldest first (PAY-7 rule 4). `left` is what is
 * more than the store owes; the server checks the split again.
 */
export function splitPayment(amount: number, deliveries: Unpaid[]) {
  let left = amount;
  const allocations: { deliveryId: string; amount: number }[] = [];
  for (const d of deliveries
    .filter((x) => x.remainingValue > 0)
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate))) {
    if (left <= 0) break;
    const take = Math.min(left, d.remainingValue);
    allocations.push({ deliveryId: d.id, amount: take });
    left -= take;
  }
  return { allocations, left };
}
