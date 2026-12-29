import { useEffect, useState } from 'react';
import { get, SIGNED_OUT } from './api';
import { itemKey } from './barcode';
import { storePath } from './guest';
import { setReportsAllowed } from './unregistered-report';

/**
 * Decided 2026-12-12 (owner: a product in the system was sometimes "not sold in the app"): the
 * phone keeps the store's barcodes and client prices, loaded when the store opens and refreshed
 * in the background, so a scan is matched at once and only an unknown code is asked about. The
 * server still adds and prices every line, and checks prices again at Pay.
 */
export interface CatalogItem {
  productId: string;
  name: string;
  pack: string | null;
  price: number | null;
  unitsPerScan: number;
}

export interface CatalogResponse {
  items: {
    productId: string;
    name: string;
    pack: string | null;
    price: number | null;
    barcodes: { code: string; unitsPerScan: number }[];
  }[];
  /** Whether the store's admins want reports of codes it does not have (decided 2026-12-12). */
  reportUnknown?: boolean;
}

export type ScanCatalog = Map<string, CatalogItem>;

/** Every barcode under its item key, so 711844120013 and 0711844120013 find the same item. */
export function indexCatalog(res: CatalogResponse): ScanCatalog {
  const out: ScanCatalog = new Map();
  for (const i of res.items) {
    for (const b of i.barcodes) {
      out.set(itemKey(b.code), {
        productId: i.productId,
        name: i.name,
        pack: i.pack,
        price: i.price,
        unitsPerScan: b.unitsPerScan,
      });
    }
  }
  return out;
}

/** What the phone knows of a scanned code; null when it does not know it (ask the server). */
export function matchCode(catalog: ScanCatalog | null, code: string): CatalogItem | null {
  return catalog?.get(itemKey(code.trim())) ?? null;
}

/** How often the catalog is read again while the Scan tab is open. */
export const CATALOG_REFRESH_MS = 5 * 60_000;

/** In memory only, one per store, kept while moving between tabs; gone on reload or sign-out. */
const cache = new Map<string, ScanCatalog>();

if (typeof window !== 'undefined') window.addEventListener(SIGNED_OUT, () => cache.clear());

/**
 * The store's catalog: the copy in memory at once, then a fresh one, again when the app comes
 * back to the front, when the connection returns, and every few minutes. A failed read keeps the
 * last copy (scans the phone does not know are asked about anyway). A guest reads the store's
 * public catalog (decided 2026-12-15), with the same prices a member sees. `open` false reads
 * nothing: the store would refuse it (issue 146).
 */
export function useScanCatalog(storeId: string, guest = false, open = true): ScanCatalog | null {
  const [catalog, setCatalog] = useState<ScanCatalog | null>(() => cache.get(storeId) ?? null);
  useEffect(() => {
    let live = true;
    setCatalog(cache.get(storeId) ?? null);
    if (!open) return;
    const load = () => {
      get<CatalogResponse>(`${storePath(storeId, guest)}/scan-catalog`)
        .then((res) => {
          const next = indexCatalog(res);
          cache.set(storeId, next);
          setReportsAllowed(storeId, res.reportUnknown === true);
          if (live) setCatalog(next);
        })
        .catch(() => undefined);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    load();
    const timer = setInterval(load, CATALOG_REFRESH_MS);
    window.addEventListener('online', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('online', load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [storeId, guest, open]);
  return catalog;
}

/**
 * Issue 146: whether to ask for the store's barcodes. Inside, yes; else what the store's page
 * says, and nothing until that page is here. A page without the answer (an older server) asks.
 */
export function catalogOpen(inside: boolean, page: { canScan?: boolean } | null | undefined) {
  return inside || (page ? page.canScan !== false : false);
}

/**
 * Decided 2026-12-19: whether the store has a scanned code, for the camera to hold an unknown one
 * a moment (a misread). Undefined when the phone cannot tell: no catalog yet, a weighed item's
 * price label (in-store codes start with 2) or anything that is not a shop barcode (a QR code).
 */
export function knownCode(catalog: ScanCatalog | null, code: string): boolean | undefined {
  if (!catalog || !catalog.size) return undefined;
  if (matchCode(catalog, code)) return true;
  const c = code.trim();
  if (!/^\d{8,14}$/.test(c) || /^0*2\d{11,12}$/.test(c)) return undefined;
  return false;
}
