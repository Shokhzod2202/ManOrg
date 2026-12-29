import type { Purchase } from '../shared';
import { api } from './api';
import { db } from './db';

/**
 * The current pass, kept on the phone in the encrypted database, so it opens at the door without a
 * signal. A new pass replaces the one before it, as on the server.
 */
export interface SavedPass {
  code: string;
  expiresAt: string;
  purchase: Purchase;
}
const key = (id: string) => `pass.${id}`;
/** A pass about to run out is not worth showing: a new one is asked for. */
const MIN_LEFT_MS = 60_000;

export function savedPass(id: string, now = Date.now()): SavedPass | null {
  try {
    const p = JSON.parse(db.get(key(id)) ?? 'null') as SavedPass | null;
    if (p && Date.parse(p.expiresAt) - now > MIN_LEFT_MS) return p;
  } catch {
    // Unreadable: ask for a new one.
  }
  return null;
}

export async function newPass(id: string): Promise<SavedPass> {
  const p = await api.post<SavedPass>(`/client/purchases/${id}/pass`);
  db.set(key(id), JSON.stringify(p));
  return p;
}

export const forgetPass = (id: string): void => db.set(key(id), null);
