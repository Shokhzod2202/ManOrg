/**
 * Decided 2026-12-15 (owner, guest mode): anyone can open the client app without an account,
 * look at a store and check prices. What needs an account (coupons, transfers, messages, the
 * basket until guests get their own) stays visible but greyed out, and tapping it asks to sign in.
 */

/** A store's own API paths: the member routes, or the public guest routes (no personal data). */
export function storePath(storeId: string, guest: boolean): string {
  const id = encodeURIComponent(storeId);
  return guest ? `/client/guest/stores/${id}` : `/client/stores/${id}`;
}

/** Screens that need an account. A guest sees them greyed out and is asked to sign in. */
const LOCKED = ['/app/coupons', '/app/purchases', '/app/chats', '/app/basket'];

export function lockedForGuest(path: string): boolean {
  if (LOCKED.some((p) => path === p || path.startsWith(`${p}/`))) return true;
  return /^\/app\/stores\/[^/]+\/(chat|pickup|ask)(\/|$)/.test(path);
}

/** Opens the "Sign in to use this" sheet (the app layout listens). */
export const SIGN_IN_EVENT = 'haydar:sign-in';

export function askToSignIn(): void {
  window.dispatchEvent(new Event(SIGN_IN_EVENT));
}

/**
 * The join link a guest came in by (poster QR or a link the store sent), kept on this phone so
 * that signing up later can join that store. Per device; the server checks the link again.
 */
const JOIN_KEY = 'haydar.client.join';

export interface SavedJoin {
  storeId: string;
  token: string;
  fromQr: boolean;
}

export function rememberJoin(j: SavedJoin): void {
  try {
    window.localStorage.setItem(JOIN_KEY, JSON.stringify(j));
  } catch {
    // Private mode: the store is still remembered for this visit.
  }
}

export function savedJoin(): SavedJoin | null {
  try {
    const v = JSON.parse(window.localStorage.getItem(JOIN_KEY) ?? 'null') as SavedJoin | null;
    return v && typeof v.storeId === 'string' && typeof v.token === 'string' ? v : null;
  } catch {
    return null;
  }
}

/** The saved link is used up once the account joined that store. */
export function forgetJoin(storeId: string): void {
  try {
    if (savedJoin()?.storeId === storeId) window.localStorage.removeItem(JOIN_KEY);
  } catch {
    // Nothing kept.
  }
}
