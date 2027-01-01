import { event } from '@manorg/app-native';
import { useEffect, useSyncExternalStore } from 'react';
import { type Deal, dealsOf, type StorePage } from '../shared';

/** The app-only sales of each store whose page was opened, for the top bar to take turns with. */
const known = new Map<string, Deal[]>();
const changed = event();
const NONE: Deal[] = [];

/** Scan and a store's own page already have the store's prices: the bar asks for nothing more. */
export function useShowDeals(page: StorePage | null | undefined): void {
  useEffect(() => {
    if (!page) return;
    known.set(page.store.id, dealsOf(page.appSales));
    changed.fire();
  }, [page]);
}

export function useBarDeals(storeId: string | undefined): Deal[] {
  const read = () => (storeId ? known.get(storeId) : undefined) ?? NONE;
  return useSyncExternalStore(changed.on, read, read);
}
