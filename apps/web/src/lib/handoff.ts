import { post, refresh, session, sessionCall } from './api';
import { STORE_APP_URL } from './links';

/**
 * Decided 2026-12-29 (issue 140): the store app and the Bakery app keep separate sign-ins, so
 * opening one from the other asked for the password again. The app that is left makes a one-time
 * code (POST /me/session-handoff, 60 seconds, once) and puts it after the # of the other app's
 * address; the app that opens takes it off the address at once and signs in with it. Without a
 * code, or with one that no longer works, the usual sign-in page shows.
 *
 * A code is used only when the browser says the page was opened from one of our own two apps, or
 * when the page is inside the Haydar Systems phone app, which puts a mark on the page before it
 * loads (decided 2026-12-29). A link someone sends can therefore never sign a person in to another
 * account.
 */
const HASH = /^#signin=([0-9a-f-]{36})\.([\w-]{20,200})$/;

export interface Arrival {
  userId: string;
  code: string;
}

export const handoffHash = (a: Arrival) => `#signin=${a.userId}.${a.code}`;

/** Set by the phone app on its own pages; a website or a link cannot set it on ours. */
declare global {
  interface Window {
    __HAYDAR_APP__?: boolean;
  }
}

/** The code in an address, when the page was opened from one of `trusted` (origins) or by our app. */
export function arrivalFrom(
  hash: string,
  referrer: string,
  trusted: string[],
  inApp = false,
): Arrival | null {
  const m = HASH.exec(hash);
  if (!m) return null;
  const arrival = { userId: m[1]!, code: m[2]! };
  if (inApp) return arrival;
  let from: string;
  try {
    from = new URL(referrer).origin;
  } catch {
    return null;
  }
  return trusted.includes(from) ? arrival : null;
}

/** Whose access token this is; read here only to compare, the server checks the token itself. */
export function tokenUser(token: string | null): string | null {
  try {
    const part = (token ?? '').split('.')[1] ?? '';
    const claims = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: string };
    return claims.sub ?? null;
  } catch {
    return null;
  }
}

async function signInFromOtherApp(): Promise<void> {
  const { hash, pathname, search } = window.location;
  if (!hash.startsWith('#signin=')) return;
  // Off the address first, so it is not kept in the history, copied or shared.
  window.history.replaceState(null, '', pathname + search);
  const arrival = arrivalFrom(
    hash,
    document.referrer,
    [window.location.origin, new URL(STORE_APP_URL, window.location.origin).origin],
    window.__HAYDAR_APP__ === true,
  );
  if (!arrival) return;
  // Already signed in here as the same person: that session goes on.
  if (session.access() || (await refresh())) {
    if (tokenUser(session.access()) === arrival.userId) return;
  }
  // A code that no longer works leaves the sign-in here as it was.
  await sessionCall('handoff', { code: arrival.code }).catch(() => undefined);
}

let arriving: Promise<void> | null = null;
/** Signs in with the code this page was opened with, if any. Done once per page load. */
export function arrive(): Promise<void> {
  arriving ??= signInFromOtherApp();
  return arriving;
}

/** Opens an address in the other app, signed in as the same person. */
export async function openOtherApp(url: string, { replace = false } = {}): Promise<void> {
  const userId = tokenUser(session.access());
  const made = userId
    ? await post<{ code: string }>('/me/session-handoff', undefined, {
        org: null,
        quiet: true,
      }).catch(() => null)
    : null;
  // The other app needs to know where the page was opened from (this app's origin, no more), also
  // where this address is served with a stricter policy.
  const policy = document.createElement('meta');
  policy.name = 'referrer';
  policy.content = 'origin';
  document.head.append(policy);
  const to = made && userId ? url + handoffHash({ userId, code: made.code }) : url;
  if (replace) window.location.replace(to);
  else window.location.assign(to);
}
