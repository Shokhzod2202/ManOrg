import { useEffect, useSyncExternalStore } from 'react';
import { api, onSignedOut } from './api';
import { everyWhileInFront, onAwake } from './awake';
import { useSession } from './session';

/** Unread messages from stores, for the badge on the bar and the Map tab: one shared count. */
export interface ChatRow {
  storeId: string;
  storeName: string;
  unread: number;
  last: { body: string; mine: boolean; createdAt: string } | null;
}
interface Rows {
  rows: ChatRow[];
  loaded: boolean;
}
let state: Rows = { rows: [], loaded: false };
const listeners = new Set<() => void>();
const put = (s: Rows) => {
  state = s;
  for (const l of listeners) l();
};
onSignedOut(() => put({ rows: [], loaded: false }));

export const refreshUnread = (): void =>
  void api
    .get<{ items: ChatRow[] }>('/client/chats')
    .then((r) => put({ rows: r.items, loaded: true }))
    .catch(() => undefined);

/** Mounted once, at the top of the app. */
export function useUnreadWatch() {
  const signedIn = Boolean(useSession().me);
  useEffect(() => {
    if (!signedIn) return;
    refreshUnread();
    const stop = everyWhileInFront(30_000, refreshUnread);
    const off = onAwake(refreshUnread);
    return () => {
      stop();
      off();
    };
  }, [signedIn]);
}

export function useUnread() {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
    () => state,
  );
  return {
    ...s,
    total: s.rows.reduce((n, r) => n + r.unread, 0),
    of: (storeId: string) => s.rows.find((r) => r.storeId === storeId)?.unread ?? 0,
  };
}
