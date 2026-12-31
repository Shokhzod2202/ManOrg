import { type OrganizationType } from '../generated/prisma/client';

/**
 * Decided 2026-12-10 (owner): the notifications an organization can route, grouped as people see
 * them in Settings → Notifications.
 *
 * - `audience: 'admins'`: normally sent to every admin. Switching Employees on sends it to every
 *   active employee too, but only where `employees` is true: types that carry money, partners'
 *   details or applications stay with admins and named admins.
 * - `audience: 'person'`: sent to one person (the assignee, the person who asked). The switches
 *   only filter who of them gets it and where; nobody else is added.
 */
export interface NoticeType {
  type: string;
  group:
    'orders' | 'deliveries' | 'payments' | 'stock' | 'people' | 'tasks' | 'partners' | 'checkout';
  audience: 'admins' | 'person';
  /** May employees get it at all. */
  employees: boolean;
  /** The organization types that receive it. */
  orgs: readonly OrganizationType[];
  /** Already sent to every member today, so Employees starts switched on. */
  staff?: boolean;
}

const SELLER: readonly OrganizationType[] = ['provider', 'distributor'];
const STORE: readonly OrganizationType[] = ['contractor'];
const MARKET: readonly OrganizationType[] = ['provider', 'distributor', 'contractor'];

export const NOTICE_TYPES: readonly NoticeType[] = [
  // Orders
  { type: 'order.placed', group: 'orders', audience: 'admins', employees: true, orgs: SELLER },
  {
    type: 'order.change_requested',
    group: 'orders',
    audience: 'admins',
    employees: true,
    orgs: SELLER,
  },
  { type: 'order.edited', group: 'orders', audience: 'admins', employees: true, orgs: STORE },
  { type: 'order.confirmed', group: 'orders', audience: 'admins', employees: true, orgs: STORE },
  {
    type: 'order.change_accepted',
    group: 'orders',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  {
    type: 'order.change_rejected',
    group: 'orders',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  { type: 'order.prompt', group: 'orders', audience: 'admins', employees: true, orgs: STORE },
  { type: 'order.standing_due', group: 'orders', audience: 'admins', employees: true, orgs: STORE },
  // Decided 2026-12-29 (owner, issue 167): the store's own reminder to order from a supplier.
  {
    type: 'order.reminder',
    group: 'orders',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  // Decided 2026-12-14 (owner): the supplier's reminder on the delivery day.
  {
    type: 'order.delivery_today',
    group: 'orders',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  {
    type: 'order.expected_time',
    group: 'orders',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  // Decided 2026-12-10 (owner): the driver or loader chosen for an order.
  {
    type: 'order.assigned',
    group: 'orders',
    audience: 'person',
    employees: true,
    orgs: ['distributor'],
  },
  // Deliveries
  {
    type: 'delivery.completed',
    group: 'deliveries',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  {
    type: 'delivery.approx_time_changed',
    group: 'deliveries',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  {
    type: 'delivery.change_requested',
    group: 'deliveries',
    audience: 'admins',
    employees: true,
    orgs: MARKET,
  },
  {
    type: 'delivery.change_approved',
    group: 'deliveries',
    audience: 'admins',
    employees: true,
    orgs: MARKET,
  },
  {
    type: 'delivery.change_rejected',
    group: 'deliveries',
    audience: 'admins',
    employees: true,
    orgs: MARKET,
  },
  {
    type: 'stock.receive_needed',
    group: 'deliveries',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
  // Payments: money stays with admins (F-001).
  {
    type: 'payment.requested',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  {
    type: 'payment.reminder',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  // Decided 2026-12-29 (owner, issue 167): the store's own reminders to pay and to ask for a tax
  // invoice.
  {
    type: 'payment.own_reminder',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  {
    type: 'payment.tax_invoice_missing',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  // Decided 2026-12-29 (owner, issue 167): what is owed, confirmed by both sides.
  {
    type: 'payment.balance_proposed',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: ['distributor', 'contractor'],
  },
  {
    type: 'payment.balance_agreed',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: ['distributor', 'contractor'],
  },
  {
    type: 'payment.submitted',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: SELLER,
  },
  { type: 'payment.logged', group: 'payments', audience: 'admins', employees: false, orgs: STORE },
  {
    type: 'payment.approved',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  {
    type: 'payment.rejected',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  {
    type: 'payment.reversed',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  {
    type: 'payment.confirmed',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: SELLER,
  },
  {
    type: 'payment.disputed',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: SELLER,
  },
  {
    type: 'settlement.closed',
    group: 'payments',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  // Stock
  { type: 'stock.expiring', group: 'stock', audience: 'admins', employees: true, orgs: MARKET },
  { type: 'stock.expired', group: 'stock', audience: 'admins', employees: true, orgs: MARKET },
  // Decided 2026-12-15: one daily count of near-expiry and expired lots.
  {
    type: 'stock.near_expiry',
    group: 'stock',
    audience: 'admins',
    employees: true,
    orgs: MARKET,
  },
  // Decided 2026-12-30: items that started to run out, once a day at most.
  { type: 'stock.low', group: 'stock', audience: 'admins', employees: true, orgs: STORE },
  {
    type: 'stock.count_submitted',
    group: 'stock',
    audience: 'admins',
    employees: true,
    orgs: MARKET,
  },
  {
    type: 'stock.count_approved',
    group: 'stock',
    audience: 'person',
    employees: true,
    orgs: MARKET,
  },
  {
    type: 'stock.count_rejected',
    group: 'stock',
    audience: 'person',
    employees: true,
    orgs: MARKET,
  },
  // People
  // Decided 2026-12-29 (owner, issue 167): a store offers access to its list.
  {
    type: 'supplier.access_offered',
    group: 'partners',
    audience: 'admins',
    employees: false,
    orgs: ['distributor'],
  },
  // Decided 2026-12-29 (owner, issue 167): the supplier accepted or declined.
  {
    type: 'supplier.access_decided',
    group: 'partners',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  // Decided 2026-12-29 (owner, issue 167): either side ended it.
  {
    type: 'supplier.access_ended',
    group: 'partners',
    audience: 'admins',
    employees: false,
    orgs: ['distributor', 'contractor'],
  },
  // Decided 2026-12-29 (owner, issue 167): the supplier changed a price.
  {
    type: 'supplier.price_changed',
    group: 'partners',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  // Decided 2026-12-29 (owner, issue 167): an order on a shared list.
  {
    type: 'order.shared',
    group: 'orders',
    audience: 'admins',
    employees: false,
    orgs: ['distributor'],
  },
  // Decided 2026-12-22 (owner): a store disconnected this supplier.
  {
    type: 'supplier.disconnected',
    group: 'partners',
    audience: 'admins',
    employees: false,
    orgs: SELLER,
  },
  {
    type: 'application.created',
    group: 'people',
    audience: 'admins',
    employees: false,
    orgs: MARKET,
  },
  { type: 'punch.flagged', group: 'people', audience: 'admins', employees: false, orgs: MARKET },
  {
    type: 'punch.change_decided',
    group: 'people',
    audience: 'person',
    employees: true,
    orgs: MARKET,
  },
  // Tasks
  { type: 'task.assigned', group: 'tasks', audience: 'person', employees: true, orgs: MARKET },
  { type: 'task.completed', group: 'tasks', audience: 'admins', employees: true, orgs: MARKET },
  { type: 'task.overdue', group: 'tasks', audience: 'admins', employees: true, orgs: MARKET },
  { type: 'task.comment', group: 'tasks', audience: 'person', employees: true, orgs: MARKET },
  { type: 'task.reaction', group: 'tasks', audience: 'person', employees: true, orgs: MARKET },
  // Partners
  {
    type: 'partner.details.request',
    group: 'partners',
    audience: 'admins',
    employees: false,
    orgs: MARKET,
  },
  {
    type: 'partner.details.decided',
    group: 'partners',
    audience: 'admins',
    employees: false,
    orgs: MARKET,
  },
  { type: 'chat.message', group: 'partners', audience: 'admins', employees: false, orgs: MARKET },
  // Handheld checkout (stores): staff approve clients' transfers (decided 2026-12-09).
  {
    type: 'checkout.transfer',
    group: 'checkout',
    audience: 'admins',
    employees: true,
    orgs: STORE,
    staff: true,
  },
  {
    type: 'checkout.name_mismatch',
    group: 'checkout',
    audience: 'admins',
    employees: true,
    orgs: STORE,
    staff: true,
  },
  // Roadmap "Pre-order and pickup": an order to prepare, or one the client cancelled.
  {
    type: 'checkout.pickup_order',
    group: 'checkout',
    audience: 'admins',
    employees: true,
    orgs: STORE,
    staff: true,
  },
  // Decided 2026-12-30: a client left with items to pay for by a date. Money, so admins only.
  {
    type: 'checkout.pay_later',
    group: 'checkout',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  {
    type: 'checkout.refund_request',
    group: 'checkout',
    audience: 'admins',
    employees: true,
    orgs: STORE,
    staff: true,
  },
  {
    type: 'checkout.chat_message',
    group: 'checkout',
    audience: 'admins',
    employees: true,
    orgs: STORE,
    staff: true,
  },
  // Decided 2026-12-24 (owner): a coupon a bank SMS confirmed without a clean match. Money, so
  // admins only.
  {
    type: 'checkout.coupon_glance',
    group: 'checkout',
    audience: 'admins',
    employees: false,
    orgs: STORE,
  },
  // Decided 2026-12-12 (owner): a shopper scanned a barcode the store has not registered.
  {
    type: 'checkout.unregistered_scan',
    group: 'checkout',
    audience: 'admins',
    employees: true,
    orgs: STORE,
  },
];

export const NOTICE_BY_TYPE: ReadonlyMap<string, NoticeType> = new Map(
  NOTICE_TYPES.map((n) => [n.type, n]),
);

export function noticeTypesFor(orgType: OrganizationType): NoticeType[] {
  return NOTICE_TYPES.filter((n) => n.orgs.includes(orgType));
}

export interface Channels {
  app: boolean;
  telegram: boolean;
}
export interface NoticeRule {
  admin: Channels;
  employee: Channels;
  /** Named people who get it in the app and on Telegram, whatever their role's switches say. */
  people: string[];
}
export type NoticeRules = Record<string, NoticeRule>;

/** What a type does with no saved rule: admins everywhere; employees only if it is theirs. */
export function defaultRule(n: NoticeType): NoticeRule {
  const employee = (n.audience === 'person' && n.employees) || Boolean(n.staff);
  return {
    admin: { app: true, telegram: true },
    employee: { app: employee, telegram: employee },
    people: [],
  };
}
