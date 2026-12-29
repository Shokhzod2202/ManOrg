'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { get } from './api';

/**
 * Decided 2026-12-08 (owner): the truck works like a shop's cart. An order can be saved on the
 * truck to finish later, one per supplier; the truck icon on top shows how many are waiting.
 */
export interface DraftLine {
  productId: string;
  quantity: number;
  name: string;
  unitPrice: number | null;
  /** Decided 2026-12-29 (issue 163): what a Manual supplier's line counts. */
  unit?: 'box' | 'piece';
}

export interface Draft {
  id: string;
  /**
   * manual (decided 2026-12-27, owner): one of the store's own Manual suppliers. Its lines hold
   * the items on that supplier's list, counted in boxes or pieces as each is ordered.
   */
  supplier: { id: string; name: string; manual?: boolean };
  lines: DraftLine[];
  lineCount: number;
  estimatedTotal: number;
  deliveryDate: string | null;
  updatedAt: string;
}

/** Where a saved order is finished. */
export const draftHref = (d: Pick<Draft, 'supplier'>, review = false) =>
  d.supplier.manual
    ? `/app/suppliers/own/${d.supplier.id}/order${review ? '?review=1' : ''}`
    : `/app/order?supplier=${d.supplier.id}${review ? '&review=1' : ''}`;

export const TRUCK_CHANGED = 'haydar:truck';

/** Tells the truck icon to count again (after a save, a discard or a placed order). */
export function truckChanged() {
  window.dispatchEvent(new Event(TRUCK_CHANGED));
}

export const loadDrafts = () => get<{ items: Draft[] }>('/market/order-drafts');

/** How many orders are on the truck; counted again on every page and after each change. */
export function useTruckCount(on: boolean): number {
  const path = usePathname();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const load = () =>
      loadDrafts()
        .then((r) => live && setN(r.items.length))
        .catch(() => undefined);
    void load();
    window.addEventListener(TRUCK_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(TRUCK_CHANGED, load);
    };
  }, [on, path]);
  return on ? n : 0;
}
