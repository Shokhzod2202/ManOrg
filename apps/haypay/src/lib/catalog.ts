import { useEffect, useState } from 'react';
import { type CatalogResponse, indexCatalog, type ScanCatalog } from '../shared';
import { api, copies, onSignedOut } from './api';
import { everyWhileInFront, onAwake } from './awake';
import { setReportsAllowed } from './report';
import { storePath } from './store-choice';

/**
 * The store's barcodes and prices, kept on the phone: a scan is matched at once, also without a
 * signal. Refreshed when the app comes back and every few minutes; the server still prices every
 * line and checks prices again at Pay.
 */
const REFRESH_MS = 5 * 60_000;
const ready = new Map<string, ScanCatalog>();
onSignedOut(() => ready.clear());

export function useScanCatalog(storeId: string, guest = false): ScanCatalog | null {
  const path = `${storePath(storeId, guest)}/scan-catalog`;
  const [catalog, setCatalog] = useState<ScanCatalog | null>(() => ready.get(path) ?? null);
  useEffect(() => {
    let live = true;
    const use = (res: CatalogResponse) => {
      const next = indexCatalog(res);
      ready.set(path, next);
      setReportsAllowed(storeId, res.reportUnknown === true);
      if (live) setCatalog(next);
    };
    const load = () =>
      void api
        .get<CatalogResponse>(path)
        .then((res) => {
          use(res);
          void copies.write(path, res);
        })
        .catch(() => undefined);
    if (ready.has(path)) setCatalog(ready.get(path)!);
    else
      void copies.read<CatalogResponse>(path).then((c) => {
        if (live && c && !ready.has(path)) use(c.data);
      });
    load();
    const stop = everyWhileInFront(REFRESH_MS, load);
    const off = onAwake(load);
    return () => {
      live = false;
      stop();
      off();
    };
  }, [path, storeId]);
  return catalog;
}
