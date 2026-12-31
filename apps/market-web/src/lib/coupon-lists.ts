import { mark } from './mark';

export type CouponPeriod = 'day' | 'week' | 'month';
export type CouponFilter = 'all' | 'to_glance' | 'on_hold' | 'waiting' | 'approved' | 'rejected';
export type CouponState =
  'waiting' | 'to_glance' | 'on_hold' | 'approved' | 'rejected' | 'cancelled';

export interface CouponItem {
  id: string;
  receiptNo: string;
  client: { userId: string; name: string };
  price: number;
  value: number;
  status: string;
  state: CouponState;
  sentAt: string | null;
  senderName: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectReason: string | null;
  autoApproved: boolean;
  glancedAt: string | null;
  held: { at: string; by: string | null; note: string } | null;
  amountDiffers: boolean;
  sms: {
    amount: number | null;
    depositor: string | null;
    receivedAt: string;
    matchKind: string | null;
    matchScore: number | null;
  } | null;
  proof: { url: string; type: string } | null;
}

export interface CouponOrders {
  period: CouponPeriod;
  day: string;
  from: string;
  to: string;
  items: CouponItem[];
  summary: {
    bought: number;
    received: number;
    valueGiven: number;
    used: number;
    unused: number;
    rejected: number;
  };
  open: { toGlance: number; onHold: number; waiting: number };
}

export const COUPON_PERIODS: { id: CouponPeriod; label: string }[] = [
  { id: 'day', label: mark('Day') },
  { id: 'week', label: mark('Week') },
  { id: 'month', label: mark('Month') },
];

export const COUPON_FILTERS: { id: CouponFilter; label: string }[] = [
  { id: 'all', label: mark('All') },
  { id: 'approved', label: mark('Approved') },
  { id: 'rejected', label: mark('Rejected') },
];

/** Paid and Cancelled get different colours (owner plan, 2026-12-24). */
export const COUPON_STATE: Record<CouponState, { label: string; cls: string }> = {
  waiting: { label: mark('Waiting for a check'), cls: 'grey' },
  to_glance: { label: mark('To glance at'), cls: 'warn' },
  on_hold: { label: mark('On hold'), cls: 'bad' },
  approved: { label: mark('Approved'), cls: 'ok' },
  rejected: { label: mark('Rejected'), cls: 'bad' },
  cancelled: { label: mark('Cancelled'), cls: 'grey' },
};

/** Moves a day by a whole period. */
export function shiftPeriod(day: string, period: CouponPeriod, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  if (period === 'month') {
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + n);
  } else {
    d.setUTCDate(d.getUTCDate() + n * (period === 'week' ? 7 : 1));
  }
  return d.toISOString().slice(0, 10);
}
