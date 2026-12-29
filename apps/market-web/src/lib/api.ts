import { t } from './i18n';
/**
 * The store and distributor app's API client. Same pattern as the Bakery web app: the access token
 * lives in memory, the refresh token in an httpOnly cookie that only /session/* reads.
 */
const BASE = `${process.env.NEXT_PUBLIC_API_URL ?? ''}/api/v1`;
const ORG_KEY = 'haydar.store.org';
export const SESSION_HEADER = { 'X-Manorg-Session': '1' };

let accessToken: string | null = null;

/**
 * The last data each screen showed (see useLoad), in memory only. Emptied whenever who is signed
 * in may change, so a shared phone never shows one person's data to the next.
 */
export const shownData = new Map<string, unknown>();

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

export const session = {
  access: () => accessToken,
  setAccess: (t: string | null) => {
    accessToken = t;
  },
  org: (): string | null => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(ORG_KEY);
    } catch {
      return null;
    }
  },
  setOrg: (id: string | null) => {
    try {
      if (id) window.localStorage.setItem(ORG_KEY, id);
      else window.localStorage.removeItem(ORG_KEY);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
  },
};

/** Fired when the session has truly ended (the refresh cookie is gone or was refused). */
export const SIGNED_OUT = 'haydar-store:signed-out';

/** Seconds before the access token runs out at which it is renewed ahead of time. */
const RENEW_AHEAD_MS = 60_000;

/** When the in-memory access token runs out (ms since epoch), from its `exp` claim; null if unknown. */
export function accessExpiry(token: string | null = accessToken): number | null {
  if (!token) return null;
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** True when there is no access token or it runs out within a minute. */
export function accessStale(now = Date.now()): boolean {
  const exp = accessExpiry();
  return exp === null || exp - now < RENEW_AHEAD_MS;
}

/**
 * The outcome of one refresh: `ok` (new access token), `signed-out` (no cookie, or the server
 * refused it: the person must sign in again) or `failed` (no connection, server busy or
 * restarting; the session is still good and the next try may work).
 */
export type RefreshResult = 'ok' | 'signed-out' | 'failed';

let refreshing: Promise<RefreshResult> | null = null;

function signedOut(): RefreshResult {
  accessToken = null;
  shownData.clear();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SIGNED_OUT));
  return 'signed-out';
}

async function refreshOnce(): Promise<RefreshResult> {
  const res = await fetch('/session/refresh', {
    method: 'POST',
    headers: SESSION_HEADER,
    credentials: 'same-origin',
    cache: 'no-store',
  }).catch(() => null);
  if (!res) return 'failed';
  if (res.status === 401) return signedOut();
  if (!res.ok) return 'failed';
  const data = (await res.json().catch(() => null)) as { accessToken?: string | null } | null;
  if (!data) return 'failed';
  if (!data.accessToken) return signedOut();
  accessToken = data.accessToken;
  return 'ok';
}

/**
 * A new access token from the cookie; tabs take turns, since a refresh token works once. A
 * failure that is not a sign-out (phone waking up, server restarting) is tried again shortly,
 * so a brief drop does not look like being signed out.
 */
export function refreshSession(): Promise<RefreshResult> {
  if (typeof window === 'undefined') return Promise.resolve('failed');
  const withRetry = async (): Promise<RefreshResult> => {
    let result = await refreshOnce();
    for (const wait of [800, 2500]) {
      if (result !== 'failed') break;
      await new Promise((r) => setTimeout(r, wait));
      result = await refreshOnce();
    }
    return result;
  };
  refreshing ??= (
    navigator.locks ? navigator.locks.request('haydar-store-refresh', withRetry) : withRetry()
  ).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** Same as refreshSession, as a yes/no: true when there is a fresh access token. */
export async function refresh(): Promise<boolean> {
  return (await refreshSession()) === 'ok';
}

/** Renews the access token ahead of time when it is missing or about to run out. */
export async function ensureFresh(): Promise<RefreshResult> {
  if (!accessStale()) return 'ok';
  return refreshSession();
}

export interface CallOptions {
  body?: unknown;
  /** Organization to act in; defaults to the chosen one. Null: none. */
  org?: string | null;
  ifMatch?: number;
  /** The same key sent twice (a retry) is saved once. */
  idempotencyKey?: string;
  /** Return the body as a file (a PDF), not JSON. */
  blob?: boolean;
}

export async function api<T>(
  method: string,
  path: string,
  opts: CallOptions = {},
  retried = false,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const org = opts.org === undefined ? session.org() : opts.org;
  if (org) headers['X-Organization-Id'] = org;
  if (opts.ifMatch !== undefined) headers['If-Match'] = `"${opts.ifMatch}"`;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  let body: string | FormData | undefined;
  // A file upload (payment proof) goes as multipart; the browser sets its boundary.
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const offline = () =>
    new ApiError(0, 'NETWORK', t('No connection to the server. Check the internet and try again.'));
  // An access token that ran out while the phone slept is renewed before the call, not after a
  // refused one.
  if (!retried && accessToken && accessStale() && !path.startsWith('/auth/')) {
    await refreshSession();
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    else delete headers.Authorization;
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body });
  } catch {
    throw offline();
  }
  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const outcome = await refreshSession();
    if (outcome === 'ok') return api<T>(method, path, opts, true);
    // Still signed in, only the renewal could not get through: say so, not "Sign in".
    if (outcome === 'failed') throw offline();
    throw new ApiError(401, 'UNAUTHENTICATED', t('Your session ended. Sign in again.'));
  }
  if (res.status === 401 && retried && !path.startsWith('/auth/')) signedOut();
  if (res.status === 204) return undefined as T;
  if (opts.blob && res.ok) return (await res.blob()) as T;
  const data = (await res.json().catch(() => null)) as {
    error?: { code: string; message: string; fields?: Record<string, string[]> };
  } | null;
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(
      res.status,
      e?.code ?? 'ERROR',
      e?.message ?? t('Something went wrong. Try again.'),
      e?.fields ?? {},
    );
  }
  return data as T;
}

export const get = <T>(path: string, opts?: CallOptions) => api<T>('GET', path, opts);
export const post = <T>(path: string, body?: unknown, opts?: CallOptions) =>
  api<T>('POST', path, { ...opts, body });
export const put = <T>(path: string, body?: unknown, opts?: CallOptions) =>
  api<T>('PUT', path, { ...opts, body });
export const patch = <T>(path: string, body?: unknown, opts?: CallOptions) =>
  api<T>('PATCH', path, { ...opts, body });
export const del = <T>(path: string, opts?: CallOptions) => api<T>('DELETE', path, opts);

/** Sign-in and sign-up go through this web server, which keeps the refresh cookie. */
export async function sessionCall(
  action: 'login' | 'register' | 'logout' | 'handoff',
  body?: unknown,
): Promise<void> {
  shownData.clear();
  const res = await fetch(`/session/${action}`, {
    method: 'POST',
    headers: { ...SESSION_HEADER, 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (action === 'logout') {
    accessToken = null;
    session.setOrg(null);
    return;
  }
  const data = (await res.json().catch(() => null)) as {
    accessToken?: string;
    error?: { code: string; message: string; fields?: Record<string, string[]> };
  } | null;
  if (!res.ok || !data?.accessToken) {
    const e = data?.error;
    throw new ApiError(
      res.status,
      e?.code ?? 'ERROR',
      e?.message ?? 'Could not sign in.',
      e?.fields,
    );
  }
  accessToken = data.accessToken;
}
