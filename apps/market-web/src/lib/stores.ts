import type { Terms } from '../components/terms';
import { delivered, type Order } from '../components/order-process';

/** A store that buys from this distributor, or asks to (GET /market/customers). */
export interface Customer {
  linkId: string;
  status: 'pending' | 'approved';
  organization: { id: string; name: string; typeLabel: string };
  tier: { id: string; name: string; discountPercent: number } | null;
  terms: Terms;
  /** Decided 2026-12-07: the store approves each delivery; off, it is confirmed when completed. */
  storeApproval: boolean;
}

/** A store's open orders: the one due next first (CLAUDE.md rule 8), then later ones. */
export interface StoreOrders {
  /** Earliest placed order not yet delivered. */
  due: Order;
  /** Open orders for the same delivery day as `due` (the red count). */
  dueCount: number;
  /** Every open order, earliest delivery first. */
  open: Order[];
}

/** True while an order still has to be delivered. */
export const isOpen = (o: Order) => o.status === 'placed' && !delivered(o);

/**
 * Decided 2026-12-14 (owner): each store's open orders, by store id. "Due" is the order due for
 * delivery next, never the one dated tomorrow, so the list does not change at midnight.
 */
export function openByStore(orders: Order[]): Map<string, StoreOrders> {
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

export type StoreFilter = 'all' | 'due' | 'none';

/** Decided 2026-12-14 (owner): the Stores tab filters: all, with an order due, without one. */
export function storeMatches(f: StoreFilter, hasOrder: boolean): boolean {
  return f === 'all' || (f === 'due' ? hasOrder : !hasOrder);
}
