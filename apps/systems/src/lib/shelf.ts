import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, copies, itemKey } from '@manorg/app-native';
import { scaleItemBarcodes } from '../shared';
import { orgId } from './org';

/**
 * The organization's own items with their barcodes and prices, kept on the phone, so a scan shows
 * its item at once and also without a signal. The server still decides every change.
 */
export interface ShelfItem {
  id: string;
  name: string;
  productCode: string | null;
  halalStatus: string;
  price: number | null;
  /** Each barcode and how many items one scan of it is. */
  barcodes: [code: string, units: number][];
}
export interface ShelfHit {
  item: ShelfItem;
  units: number;
}
interface Product {
  id: string;
  name: string;
  productCode?: string | null;
  halalStatus: string;
  anchorPrice: number | null;
  barcodes: { barcode: string; unitsPerScan: number }[];
}

/** Read again when older than this; a lookup on the server always has the newest anyway. */
const FRESH_MS = 30 * 60_000;
/** A list that never ends would be a fault, not a shop. */
const MAX_PAGES = 200;
const key = () => `${orgId()} shelf`;

async function loadShelf(): Promise<ShelfItem[]> {
  const items: ShelfItem[] = [];
  let cursor: string | null = null;
  for (let n = 0; n < MAX_PAGES; n += 1) {
    const page: { items: Product[]; nextCursor: string | null } = await api.get(
      `/market/products?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    for (const p of page.items)
      items.push({
        id: p.id,
        name: p.name,
        productCode: p.productCode ?? null,
        halalStatus: p.halalStatus,
        price: p.anchorPrice,
        barcodes: p.barcodes.map((b) => [b.barcode, b.unitsPerScan]),
      });
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  return items;
}

export type ShelfIndex = Map<string, ShelfHit>;

/** Every barcode under its item key, so 711844120013 and 0711844120013 find the same item. */
export function indexShelf(items: readonly ShelfItem[]): ShelfIndex {
  const out: ShelfIndex = new Map();
  for (const item of items)
    for (const [code, units] of item.barcodes) out.set(itemKey(code), { item, units });
  return out;
}

/** What the phone knows of a code. A scale label is found by its item code. */
export function findOnShelf(shelf: ShelfIndex, code: string): ShelfHit | null {
  const direct = shelf.get(itemKey(code.trim()));
  if (direct) return direct;
  for (const c of scaleItemBarcodes(code)) {
    const hit = shelf.get(itemKey(c));
    if (hit) return { item: hit.item, units: 1 };
  }
  return null;
}

/**
 * Whether the organization has a scanned code, so the camera holds an unknown one a moment (a
 * misread). Undefined when the phone cannot tell: no list yet, an in-store label or a QR code.
 */
export function onShelf(shelf: ShelfIndex, code: string): boolean | undefined {
  if (!shelf.size) return undefined;
  if (findOnShelf(shelf, code)) return true;
  const c = code.trim();
  if (!/^\d{8,14}$/.test(c) || /^0*2\d{11,12}$/.test(c)) return undefined;
  return false;
}

/** The kept list, refreshed quietly while the page is open. */
export function useShelf(): ShelfIndex {
  const k = key();
  const [items, setItems] = useState<ShelfItem[]>(() => copies.peek<ShelfItem[]>(k)?.data ?? []);
  const refresh = useCallback(async () => {
    const kept = await copies.read<ShelfItem[]>(k);
    if (kept) setItems(kept.data);
    if (kept && Date.now() - kept.savedAt < FRESH_MS) return;
    const fresh = await loadShelf();
    // Another organization may have been chosen meanwhile.
    if (key() !== k) return;
    await copies.write(k, fresh);
    setItems(fresh);
  }, [k]);
  useEffect(() => {
    // Without a signal the kept list stays.
    refresh().catch(() => undefined);
  }, [refresh]);
  return useMemo(() => indexShelf(items), [items]);
}
