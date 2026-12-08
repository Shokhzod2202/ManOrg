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
}

export interface Draft {
  id: string;
  supplier: { id: string; name: string };
  lines: DraftLine[];
  lineCount: number;
  estimatedTotal: number;
  deliveryDate: string | null;
  updatedAt: string;
}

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
