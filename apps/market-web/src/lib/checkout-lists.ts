import { mark } from './mark';

/**
 * What Handheld checkout's lists hold, its tabs, and the words for each status, for the website
 * and the phone app alike.
 */
export interface Line {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  scaleLabel: string | null;
}
export interface Purchase {
  id: string;
  receiptNo: string;
  /** staff: the buyer works at this store (decided 2026-12-10). */
  client: { userId: string; name: string; staff?: boolean };
  status: string;
  total: number;
  itemCount: number;
  couponAmount: number;
  transferAmount: number;
  orderedAt: string | null;
  sentAt: string | null;
  paidAt: string | null;
  checkedAt: string | null;
  autoApproved: boolean;
  transferCheckedAt: string | null;
  smsReceived?: boolean;
  nameMismatch?: boolean;
  amountDiffers?: boolean;
  smsDepositAmount?: number | null;
  reviewedBy: string | null;
  rejectReason: string | null;
  refundedAt: string | null;
  refundedBy: string | null;
  refundReason: string | null;
  pass: { usedAt: string | null; usedBy: string | null } | null;
  proof?: Proof | null;
  senderName?: string | null;
  lines: Line[];
}
/** Decided 2026-12-10 (owner): the client's transfer screenshot or receipt. */
export interface Proof {
  url: string;
  type: string;
}
export interface CouponOrder {
  id: string;
  receiptNo: string;
  price: number;
  value: number;
  status: string;
  sentAt: string | null;
  autoApproved: boolean;
  smsReceived?: boolean;
  nameMismatch?: boolean;
  amountDiffers?: boolean;
  smsDepositAmount?: number | null;
  proof?: Proof | null;
  senderName?: string | null;
  client?: { userId: string; name: string };
}

export type Tab = 'today' | 'payments' | 'clients' | 'setup';
export type Sub =
  | 'purchases'
  | 'pickup'
  | 'coupons'
  | 'later'
  | 'sms'
  | 'clients'
  | 'messages'
  | 'wanted'
  | 'refunds'
  | 'account'
  | 'offers'
  | 'menu'
  | 'prices'
  | 'unregistered';

/**
 * Decided 2026-12-24 (owner, Handheld checkout upgrade): 10 tabs become 4. Staff get Today,
 * Payments → Purchases and Clients → Messages, as before; the rest is for admins. The server
 * still checks every request. Decided 2026-12-26 (owner): a Manager also has coupons, clients, the
 * menu, app prices and unknown barcodes; the bank account, bank SMS, coupon offers and refunds
 * stay with admins.
 */
export type Who = 'everyone' | 'manager' | 'admin';
export const TABS: { id: Tab; label: string; who: Who }[] = [
  { id: 'today', label: mark('Today'), who: 'everyone' },
  { id: 'payments', label: mark('Payments'), who: 'everyone' },
  { id: 'clients', label: mark('Clients'), who: 'everyone' },
  { id: 'setup', label: mark('Setup'), who: 'manager' },
];
export const SUBS: Record<Tab, { id: Sub; label: string; who: Who }[]> = {
  today: [],
  payments: [
    { id: 'purchases', label: mark('Purchases'), who: 'everyone' },
    // Roadmap "Pre-order and pickup": staff see it once the store takes them.
    { id: 'pickup', label: mark('Pickup'), who: 'everyone' },
    { id: 'coupons', label: mark('Coupons'), who: 'manager' },
    { id: 'later', label: mark('Pay later'), who: 'admin' },
    { id: 'sms', label: mark('Bank SMS'), who: 'admin' },
  ],
  clients: [
    { id: 'clients', label: mark('Clients'), who: 'manager' },
    { id: 'messages', label: mark('Messages'), who: 'everyone' },
    // Roadmap "Store AI for shoppers": what clients asked the store to bring in.
    { id: 'wanted', label: mark('Wanted'), who: 'everyone' },
    { id: 'refunds', label: mark('Refunds'), who: 'admin' },
  ],
  setup: [
    { id: 'account', label: mark('Bank and auto-confirm'), who: 'admin' },
    { id: 'offers', label: mark('Coupon offers'), who: 'admin' },
    { id: 'menu', label: mark('Menu'), who: 'manager' },
    { id: 'prices', label: mark('App prices'), who: 'manager' },
    { id: 'unregistered', label: mark('Unknown barcodes'), who: 'manager' },
  ],
};
/** Old ?tab= links (notifications, bookmarks) keep working. */
export const LEGACY: Record<string, [Tab, Sub?]> = {
  transfers: ['today'],
  messages: ['clients', 'messages'],
  purchases: ['payments', 'purchases'],
  refunds: ['clients', 'refunds'],
  menu: ['setup', 'menu'],
  prices: ['setup', 'prices'],
  coupons: ['payments', 'coupons'],
  unregistered: ['setup', 'unregistered'],
};

/** Where an address opens for this person: only tabs they may use, else the first they may. */
export function checkoutPlace(
  asked: { tab?: string | null; sub?: string | null },
  who: { admin: boolean; runs: boolean },
) {
  const may = (w: Who) => w === 'everyone' || who.admin || (w === 'manager' && who.runs);
  const tabs = TABS.filter((x) => may(x.who));
  const legacy = LEGACY[asked.tab ?? ''];
  const tab: Tab = legacy ? legacy[0] : (tabs.find((x) => x.id === asked.tab)?.id ?? 'today');
  const subs = SUBS[tab].filter((x) => may(x.who));
  const wanted = legacy?.[1] ?? asked.sub;
  const sub: Sub | undefined = subs.find((x) => x.id === wanted)?.id ?? subs[0]?.id;
  return { tab, sub, tabs, subs };
}

/** What the store turned on, from GET /checkout/summary: it decides which lists have a button. */
export interface TurnedOn {
  /** Orders for pickup are on. */
  pickup?: boolean;
  /** Ask the store is on. */
  ask?: boolean;
  payLater?: { on: boolean; owing: number; overdue: number };
}

/**
 * Staff see Pickup and Wanted once the store turned them on; who runs the store always does. Pay
 * later (decided 2026-12-30) has its place once it is on, or while someone owes. The open list
 * always keeps its button.
 */
export function shownSubs<T extends { id: Sub }>(
  subs: T[],
  open: Sub | undefined,
  on: TurnedOn | null | undefined,
  runs: boolean,
): T[] {
  const has: Partial<Record<Sub, boolean>> = {
    pickup: runs || !!on?.pickup,
    wanted: runs || !!on?.ask,
    later: !!on?.payLater?.on || !!on?.payLater?.owing,
  };
  return subs.filter((x) => x.id === open || (has[x.id] ?? true));
}

/** Decided 2026-12-24 (owner): Paid is green and Cancelled is grey, so they never look alike. */
export const STATUS_PILL: Record<string, string> = {
  paid: 'ok',
  checked: 'ok',
  approved: 'ok',
  pending_payment: 'grey',
  cancelled: 'grey',
  rejected: 'bad',
  refunded: 'bad',
};

export const STATUS: Record<string, string> = {
  pending_payment: mark('Waiting for transfer'),
  paid: mark('Paid'),
  checked: mark('Paid · checked out'),
  rejected: mark('Rejected'),
  cancelled: mark('Cancelled'),
  refunded: mark('Refunded'),
  approved: mark('Approved'),
};

export interface RefundRequest {
  id: string;
  status: 'pending' | 'approved' | 'declined' | 'cancelled';
  reason: string;
  refundAccount: string | null;
  declineReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  purchase: Purchase;
}

export const REFUND_FILTERS = [
  { id: 'pending', label: mark('Waiting') },
  { id: 'approved', label: mark('Approved') },
  { id: 'declined', label: mark('Declined') },
  { id: 'cancelled', label: mark('Cancelled') },
] as const;

export interface HistoryItem {
  kind: 'purchase' | 'coupon';
  id: string;
  receiptNo: string;
  client: { userId: string; name: string };
  amount: number;
  total: number;
  status: string;
  sentAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectReason: string | null;
  autoApproved: boolean;
  transferCheckedAt: string | null;
  proof: Proof | null;
  senderName?: string | null;
  nameMismatch?: boolean;
  amountDiffers?: boolean;
  smsDepositAmount?: number | null;
}

/** YYYY-MM-DD plus n days, read as a calendar date. */
export const shiftDay = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
