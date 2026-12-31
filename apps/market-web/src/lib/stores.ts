import type { Terms } from '../components/terms';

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

export type StoreFilter = 'all' | 'due' | 'none';

/** Decided 2026-12-14 (owner): the Stores tab filters: all, with an order due, without one. */
export function storeMatches(f: StoreFilter, hasOrder: boolean): boolean {
  return f === 'all' || (f === 'due' ? hasOrder : !hasOrder);
}
