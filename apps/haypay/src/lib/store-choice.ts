import { useSyncExternalStore } from 'react';
import { db } from './db';
import { event } from './event';

/** The store last shopped in, on this phone; the server has the list of joined ones. */
const KEY = 'store';
const changed = event();
/** The basket or messages changed: the top bar counts again. */
export const barChanged = event();

export const lastStore = (): string | null => db.get(KEY);

export function rememberStore(id: string): void {
  if (db.get(KEY) === id) return;
  db.set(KEY, id);
  changed.fire();
}

export function forgetStore(): void {
  db.set(KEY, null);
  changed.fire();
}

export const useChosenStore = (): string | null =>
  useSyncExternalStore(changed.on, lastStore, lastStore);

/** The join link a guest came in by, kept so that signing up later can join that store. */
export interface SavedJoin {
  storeId: string;
  token: string;
  fromQr: boolean;
}
const JOIN = 'join';
export const rememberJoin = (j: SavedJoin): void => db.set(JOIN, JSON.stringify(j));
export function savedJoin(): SavedJoin | null {
  try {
    const v = JSON.parse(db.get(JOIN) ?? 'null') as SavedJoin | null;
    return v && typeof v.storeId === 'string' && typeof v.token === 'string' ? v : null;
  } catch {
    return null;
  }
}
export function forgetJoin(storeId: string): void {
  if (savedJoin()?.storeId === storeId) db.set(JOIN, null);
}

/** A store's own API paths: the member routes, or the public guest routes (no personal data). */
export function storePath(storeId: string, guest: boolean): string {
  const id = encodeURIComponent(storeId);
  return guest ? `/client/guest/stores/${id}` : `/client/stores/${id}`;
}
