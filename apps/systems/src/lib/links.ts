/**
 * Where a link opens in the app. The websites' own addresses are kept as they are (a "path", such
 * as "/app/orders?date=…"), so a page keeps one name everywhere. Anything unknown opens Today.
 */
export interface Target {
  /** Which website the address belongs to; null when it does not say. */
  site: 'store' | 'producer' | null;
  /** The organization the link asks for. */
  org: string | null;
  path: string;
}
const START: Target = { site: null, org: null, path: '/app' };
const SAFE = /^\/(?:app|join)(?:[/?#][\w\-./?=&%#:+,]*)?$/;

export function targetOf(url: string): Target {
  let u: URL;
  // haydar://app/orders has "app" as its host.
  const own = /^haydar:/i.test(url);
  try {
    u = new URL(own ? url.replace(/^haydar:\/*/i, 'https://x/') : url, 'https://x');
  } catch {
    return START;
  }
  // The app's own screens never come from outside with a path inside a path.
  const producer = /^\/bakery(?=\/|$)/.test(u.pathname);
  const pathname = u.pathname.replace(/^\/bakery(?=\/|$)/, '').replace(/\/+$/, '');
  const org = u.searchParams.get('org');
  if (pathname !== '/join') u.searchParams.delete('org');
  const query = u.searchParams.toString();
  const hash = u.hash.startsWith('#signin=') ? '' : u.hash;
  const path = `${pathname}${query ? `?${query}` : ''}${hash}`;
  if (!SAFE.test(path)) return START;
  return {
    site: producer ? 'producer' : own ? null : 'store',
    org: pathname !== '/join' && org && /^[0-9a-f-]{36}$/i.test(org) ? org : null,
    path,
  };
}

/** The address without what comes after it: "/app/orders?date=…" → "/app/orders". */
export const bare = (path: string): string => path.replace(/[?#].*$/, '');

/** Kept until someone is signed in, then opened once. */
let waiting: Target | null = null;
export const keepLink = (t: Target): void => void (waiting = t);
export function takeLink(): Target | null {
  const t = waiting;
  waiting = null;
  return t;
}
export const peekLink = (): Target | null => waiting;
