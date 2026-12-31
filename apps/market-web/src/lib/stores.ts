import type { StoreOrders } from './seller-rules';
import type { Terms } from './store-terms';

export { isOpen, openByStore, type StoreOrders } from './seller-rules';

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
/** Stores that see the same promotions (GET /market/store-groups). */
export interface StoreGroup {
  id: string;
  name: string;
  archived: boolean;
  storeIds: string[];
}

export type StoreFilter = 'all' | 'due' | 'none';

/** Decided 2026-12-14 (owner): the Stores tab filters: all, with an order due, without one. */
export function storeMatches(f: StoreFilter, hasOrder: boolean): boolean {
  return f === 'all' || (f === 'due' ? hasOrder : !hasOrder);
}

/** Whether a store is in the picked price tier ('tier:<id>') or store group ('group:<id>'). */
export function inStoreSet(x: Customer, key: string, groups: StoreGroup[]): boolean {
  if (!key) return true;
  const [kind, id] = key.split(':');
  if (kind === 'tier') return x.tier?.id === id;
  return groups.find((g) => g.id === id)?.storeIds.includes(x.organization.id) ?? false;
}

/** The store whose order is due first on top, stores with no order last, then by name. */
export function byDue(due: Map<string, StoreOrders>) {
  const day = (x: Customer) => due.get(x.organization.id)?.due.deliveryDate ?? '9999';
  return (a: Customer, b: Customer): number =>
    day(a).localeCompare(day(b)) || a.organization.name.localeCompare(b.organization.name);
}
