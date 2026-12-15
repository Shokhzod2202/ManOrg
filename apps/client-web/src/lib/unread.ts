'use client';
import { useEffect, useState } from 'react';
import { get } from './api';
import { useSession } from './session';

/**
 * Decided 2026-12-10 (owner): unread messages from stores, for the badge on Stores and the store
 * list. Looked up on each screen change and every 30 seconds while the app is open.
 */
export interface ChatRow {
  storeId: string;
  storeName: string;
  unread: number;
  last: { body: string; mine: boolean; createdAt: string } | null;
}

const listeners = new Set<() => void>();
/** Ask every unread badge to look again (after reading a chat). */
export const refreshUnread = () => listeners.forEach((l) => l());

export function useUnread(key?: string) {
  const [rows, setRows] = useState<ChatRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  // A guest has no messages (decided 2026-12-15): nothing is asked for.
  const signedIn = Boolean(useSession().me);
  useEffect(() => {
    if (!signedIn) {
      setRows([]);
      return;
    }
    let live = true;
    const load = () =>
      get<{ items: ChatRow[] }>('/client/chats')
        .then((r) => {
          if (!live) return;
          setRows(r.items);
          setLoaded(true);
        })
        .catch(() => undefined);
    void load();
    listeners.add(load);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30_000);
    return () => {
      live = false;
      listeners.delete(load);
      clearInterval(timer);
    };
  }, [key, signedIn]);
  return {
    rows,
    loaded,
    total: rows.reduce((n, r) => n + r.unread, 0),
    of: (storeId: string) => rows.find((r) => r.storeId === storeId)?.unread ?? 0,
  };
}
