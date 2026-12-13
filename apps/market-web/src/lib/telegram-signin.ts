import { SESSION_HEADER, session, shownData } from './api';

/**
 * Decided 2026-12-13 (owner): inside the Telegram Mini App, a person whose Telegram is connected
 * to their account is signed in without the form. Never a sign-up: with no connected account the
 * usual sign-in form shows.
 *
 * Telegram opens a Mini App with its signed launch data in the address (#tgWebAppData=…). It is
 * kept for this tab when the page first loads, because moving between pages drops the hash. The
 * server checks the signature; nothing here is trusted on its own.
 *
 * Signing out keeps the person signed out for the rest of that launch: the launch's auth_date is
 * remembered, and only a newer launch (closing the Mini App and opening it again from the bot)
 * signs in by itself again.
 */
const LAUNCH_KEY = 'haydar.store.tgLaunch';
const SIGNED_OUT_KEY = 'haydar.store.tgSignedOutAt';
const TRIED_KEY = 'haydar.store.tgTried';

export interface TelegramAccount {
  id: string;
  name: string;
  email: string | null;
}

export type TelegramSignInResult =
  { kind: 'signed-in' } | { kind: 'choose'; accounts: TelegramAccount[] } | { kind: 'none' };

function read(store: 'local' | 'session', key: string): string | null {
  try {
    return (store === 'local' ? window.localStorage : window.sessionStorage).getItem(key);
  } catch {
    return null;
  }
}
function write(store: 'local' | 'session', key: string, value: string | null): void {
  try {
    const s = store === 'local' ? window.localStorage : window.sessionStorage;
    if (value === null) s.removeItem(key);
    else s.setItem(key, value);
  } catch {
    // Storage blocked: this launch simply does not sign in by itself.
  }
}

/** Keeps the Mini App's launch data from the first address of this tab. Call once at start. */
export function captureTelegramLaunch(): void {
  if (typeof window === 'undefined') return;
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash.includes('tgWebAppData=')) return;
  const data = new URLSearchParams(hash).get('tgWebAppData');
  if (data) write('session', LAUNCH_KEY, data);
}

function launchData(): string | null {
  if (typeof window === 'undefined') return null;
  // Taken here too: a page's own effects run before the session's start-up.
  captureTelegramLaunch();
  return read('session', LAUNCH_KEY);
}

function authDate(initData: string): number {
  return Number(new URLSearchParams(initData).get('auth_date')) || 0;
}

/** Whether this launch may still sign in by itself (not signed out, not already refused). */
export function telegramLaunchUsable(): boolean {
  const data = launchData();
  if (!data) return false;
  const at = authDate(data);
  const signedOutAt = Number(read('local', SIGNED_OUT_KEY)) || 0;
  if (at <= signedOutAt) return false;
  return read('session', TRIED_KEY) !== String(at);
}

/** Remembers that the person signed out during this launch. */
export function markTelegramSignedOut(): void {
  const data = launchData();
  const at = data ? authDate(data) : Math.floor(Date.now() / 1000);
  write('local', SIGNED_OUT_KEY, String(at));
}

/**
 * Asks the server to sign in with this launch. With several connected accounts the answer lists
 * them, and `userId` picks one.
 */
export async function telegramSignIn(userId?: string): Promise<TelegramSignInResult> {
  const data = launchData();
  if (!data) return { kind: 'none' };
  shownData.clear();
  let res: Response;
  try {
    res = await fetch('/session/telegram', {
      method: 'POST',
      headers: { ...SESSION_HEADER, 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(userId ? { initData: data, userId } : { initData: data }),
    });
  } catch {
    return { kind: 'none' };
  }
  const body = (await res.json().catch(() => null)) as {
    accessToken?: string;
    accounts?: TelegramAccount[];
  } | null;
  if (res.ok && body?.accessToken) {
    session.setAccess(body.accessToken);
    return { kind: 'signed-in' };
  }
  if (res.ok && body?.accounts?.length) return { kind: 'choose', accounts: body.accounts };
  // Not connected, or the launch was refused: the form shows, and this launch is not tried again.
  write('session', TRIED_KEY, String(authDate(data)));
  return { kind: 'none' };
}

/** The person chose the form instead of the connected accounts. */
export function skipTelegramLaunch(): void {
  const data = launchData();
  if (data) write('session', TRIED_KEY, String(authDate(data)));
}
