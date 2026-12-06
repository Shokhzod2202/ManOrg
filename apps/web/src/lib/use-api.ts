'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, get, onOrgChange, session } from './api';

const listeners = new Set<(prefixes: string[]) => void>();

/**
 * After a change, reloads every list on screen whose endpoint starts with one of the prefixes,
 * so another part of the page (or the menu) never shows stale data, e.g. approving an
 * application refreshes the members list.
 */
export function refreshApi(...prefixes: string[]): void {
  for (const l of listeners) l(prefixes);
}

/** Loads a GET endpoint; `path` null skips loading. Every screen shows loading, error and empty states. */
export function useApi<T>(path: string | null, refreshMs?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  // Decided 2026-12-02 (widened 2026-12-03): only the newest request's answer is used. An older
  // answer that lands later (another tab or day, or the list as it was before a change) is
  // dropped, so it never overwrites the newer list.
  const latest = useRef(0);
  // Decided 2026-12-07: the same path answers differently in each organization, so switching
  // organization loads again and never keeps showing the old organization's data.
  const org = useSyncExternalStore(onOrgChange, session.org, () => null);
  const [shownOrg, setShownOrg] = useState(org);
  if (shownOrg !== org) {
    // The old organization's answer leaves the screen at once; the load below brings the new
    // one, and an answer still on its way for the old organization is dropped (`latest`).
    setShownOrg(org);
    setData(null);
    setError(null);
    setLoading(Boolean(path));
  }

  const load = useCallback(async () => {
    const mine = ++latest.current;
    if (!path) return;
    try {
      const next = await get<T>(path);
      if (mine !== latest.current) return;
      setData(next);
      setError(null);
    } catch (e) {
      if (mine !== latest.current) return;
      setError(e instanceof ApiError ? e : new ApiError(0, 'ERROR', 'Something went wrong.'));
    } finally {
      if (mine === latest.current) setLoading(false);
    }
    // `org` is not read here, but a new organization must make a new load.
  }, [path, org]);

  useEffect(() => {
    setLoading(Boolean(path));
    void load();
    if (!refreshMs) return;
    const t = setInterval(() => void load(), refreshMs);
    return () => clearInterval(t);
  }, [load, path, refreshMs]);

  useEffect(() => {
    if (!path) return;
    const onRefresh = (prefixes: string[]) => {
      if (prefixes.some((p) => path.startsWith(p))) void load();
    };
    listeners.add(onRefresh);
    return () => {
      listeners.delete(onRefresh);
    };
  }, [load, path]);

  return { data, error, loading, reload: load, setData };
}
