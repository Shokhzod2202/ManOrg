import { addDays, rangeOf } from './shift-rules';
import { mark } from './mark';

/** A distributor's orders: where each is and what comes next, for the website and the app alike. */
/** One store's order, as the distributor that sells to it sees it. */
export interface SellerOrder {
  id: string;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: 'placed' | 'cancelled';
  lines: { productId: string; productName: string; quantity: number }[];
  value?: { kind: 'estimate' | 'actual'; amount: number } | null;
  /** Decided 2026-12-30: how far over the store's credit limit it was when placed. */
  creditOver?: number | null;
  confirmedAt?: string | null;
  sellerNote?: string | null;
  openChangeRequestIds?: string[];
  approxTime?: { start: string; end: string } | null;
  processingAt?: string | null;
  expectedTime?: string | null;
  driver?: { id: string; name: string } | null;
  loader?: { id: string; name: string } | null;
  delivery?: { id: string; status: string } | null;
  version: number;
}
export interface SellerDelivery {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: string;
  lines: { productId: string; productName: string; deliveredQuantity: number }[];
  totalValue?: number | null;
}

/** One line of an order's pick list. */
export interface PickItem {
  productId: string;
  code: string | null;
  barcode: string | null;
  name: string;
  quantity: number;
  caseQuantity: number | null;
  boxes: number | null;
  loose: number | null;
}
/** Deliveries in these states are done by the distributor (F-001 rule 1). */
const DONE = ['completed', 'confirmed', 'change_requested'];
export const delivered = (o: SellerOrder) => !!o.delivery && DONE.includes(o.delivery.status);

/** Sent, Confirmed, Delivered: where an order is (decided 2026-12-06, store plan). To translate. */
export function sellerStage(o: SellerOrder): [string, string] {
  if (o.status === 'cancelled') return [mark('Cancelled'), 'grey'];
  if (delivered(o)) return [mark('Delivered'), 'ok'];
  if (o.confirmedAt) return [mark('Confirmed'), ''];
  return o.processingAt ? [mark('Processing'), 'warn'] : [mark('New'), 'warn'];
}

export const ORDER_STEPS = [
  mark('Placed'),
  mark('Processing'),
  mark('Confirmed'),
  mark('Delivered'),
];

/** The last step done: 0 placed, 1 processing, 2 confirmed, 3 delivered. */
export function reached(o: SellerOrder): number {
  if (delivered(o)) return 3;
  if (o.confirmedAt) return 2;
  return o.processingAt ? 1 : 0;
}

/** The one next step: start, then check and confirm, then complete the delivery. */
export function nextStep(o: SellerOrder): 'process' | 'confirm' | 'complete' | null {
  if (o.status !== 'placed' || delivered(o)) return null;
  if (!o.processingAt) return 'process';
  return o.confirmedAt ? 'complete' : 'confirm';
}

/** A store's open orders: the one due next first (CLAUDE.md rule 8), then later ones. */
export interface StoreOrders {
  /** Earliest placed order not yet delivered. */
  due: SellerOrder;
  /** Open orders for the same delivery day as `due` (the red count). */
  dueCount: number;
  /** Every open order, earliest delivery first. */
  open: SellerOrder[];
}

/** True while an order still has to be delivered. */
export const isOpen = (o: SellerOrder) => o.status === 'placed' && !delivered(o);

/**
 * Decided 2026-12-14 (owner): each store's open orders, by store id. "Due" is the order due for
 * delivery next, never the one dated tomorrow, so the list does not change at midnight.
 */
export function openByStore(orders: SellerOrder[]): Map<string, StoreOrders> {
  const out = new Map<string, StoreOrders>();
  const open = orders
    .filter(isOpen)
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate) || a.id.localeCompare(b.id));
  for (const o of open) {
    const s = out.get(o.contractor.id);
    if (!s) out.set(o.contractor.id, { due: o, dueCount: 1, open: [o] });
    else {
      s.open.push(o);
      if (o.deliveryDate === s.due.deliveryDate) s.dueCount += 1;
    }
  }
  return out;
}

/** Monday of the week holding a day. */
export const mondayOf = (day: string): string => rangeOf('week', day).from;
/** Every order not yet delivered, whatever its day, so nothing new is ever out of sight. */
export const openRange = (today: string) => ({ from: addDays(today, -21), to: addDays(today, 41) });

/** Delivered and cancelled orders by store name, for the week's history. */
export function historyByStore(orders: SellerOrder[]): [store: string, SellerOrder[]][] {
  const m = new Map<string, SellerOrder[]>();
  for (const o of orders)
    if (o.status === 'cancelled' || delivered(o))
      m.set(o.contractor.name, [...(m.get(o.contractor.name) ?? []), o]);
  return [...m].sort((a, b) => a[0].localeCompare(b[0]));
}

export interface OrderPerson {
  displayName: string | null;
  workRoles?: string[];
  user: { id: string; name: string };
}
export const personName = (m: OrderPerson): string => m.displayName || m.user.name;
export const hasJob = (m: OrderPerson, job: string): boolean => (m.workRoles ?? []).includes(job);
/** People for a job: those marked for it in People first, then by name. */
export const forJob = <T extends OrderPerson>(all: T[], job: 'driver' | 'loader'): T[] =>
  [...all].sort(
    (a, b) =>
      Number(hasJob(b, job)) - Number(hasJob(a, job)) || personName(a).localeCompare(personName(b)),
  );
