import { useEffect, useSyncExternalStore } from 'react';
import { api, everyWhileInFront, onAwake, onSignedOut } from '@manorg/app-native';
import { useSession } from './session';

/** Unread notifications, for the bell: one shared count. */
let count = 0;
const listeners = new Set<() => void>();
const put = (n: number) => {
  count = n;
  for (const l of listeners) l();
};
onSignedOut(() => put(0));

export const refreshUnread = (): void =>
  void api
    .get<{ items: unknown[] }>('/notifications?unread=true', { org: null })
    .then((r) => put(r.items.length))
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
export const useUnread = (): number =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => count,
    () => count,
  );
