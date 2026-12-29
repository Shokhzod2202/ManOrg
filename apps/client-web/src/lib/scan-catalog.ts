import { useEffect, useState } from 'react';
import { get, SIGNED_OUT } from './api';
import { storePath } from './guest';
import { type CatalogResponse, indexCatalog, type ScanCatalog } from './scan-index';
import { setReportsAllowed } from './unregistered-report';

export * from './scan-index';

/** How often the catalog is read again while the Scan tab is open. */
export const CATALOG_REFRESH_MS = 5 * 60_000;

/** In memory only, one per store, kept while moving between tabs; gone on reload or sign-out. */
const cache = new Map<string, ScanCatalog>();

if (typeof window !== 'undefined') window.addEventListener(SIGNED_OUT, () => cache.clear());

/**
 * The store's catalog: the copy in memory at once, then a fresh one, again when the app comes
 * back to the front, when the connection returns, and every few minutes. A failed read keeps the
 * last copy (scans the phone does not know are asked about anyway). A guest reads the store's
 * public catalog (decided 2026-12-15), with the same prices a member sees.
 */
export function useScanCatalog(storeId: string, guest = false): ScanCatalog | null {
  const [catalog, setCatalog] = useState<ScanCatalog | null>(() => cache.get(storeId) ?? null);
  useEffect(() => {
    let live = true;
    setCatalog(cache.get(storeId) ?? null);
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
  }, [storeId, guest]);
  return catalog;
}
