import { useEffect, useSyncExternalStore } from 'react';
import { type Deal, dealsOf } from './deals';
import type { StorePage } from './types';

/** What the open page gives the top bar to show: it already has the store's prices. */
const NONE: { storeId: string; deals: Deal[] } | null = null;
let shown: { storeId: string; deals: Deal[] } | null = NONE;
const watching = new Set<() => void>();
const set = (v: typeof shown) => {
  shown = v;
  for (const f of watching) f();
};

/** Scan and a store's own page: their app-only sales take turns with the greeting. */
export function useShowDeals(page: StorePage | null | undefined): void {
  useEffect(() => {
    if (!page) return;
    const mine = { storeId: page.store.id, deals: dealsOf(page.appSales) };
    set(mine);
    return () => {
      if (shown === mine) set(NONE);
    };
  }, [page]);
}

/** The sales of the store named in the bar; none when the open page is about something else. */
export function useBarDeals(storeId: string | undefined): Deal[] {
  const now = useSyncExternalStore(
    (f) => {
      watching.add(f);
      return () => watching.delete(f);
    },
    () => shown,
    () => NONE,
  );
  return now && now.storeId === storeId ? now.deals : EMPTY;
}
const EMPTY: Deal[] = [];
