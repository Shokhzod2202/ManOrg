/**
 * The store and distributor app's API client. Same pattern as the Bakery web app: the access token
 * lives in memory, the refresh token in an httpOnly cookie that only /session/* reads.
 */
import { withBase } from './base-path';
const BASE = `${process.env.NEXT_PUBLIC_API_URL ?? ''}/api/v1`;
const ORG_KEY = 'haydar.store.org';
export const SESSION_HEADER = { 'X-Manorg-Session': '1' };

let accessToken: string | null = null;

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

let refreshing: Promise<boolean> | null = null;

/** A new access token from the cookie; tabs take turns, since a refresh token works once. */
export function refresh(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  const once = async () => {
    const res = await fetch(withBase('/session/refresh'), {
      method: 'POST',
      headers: SESSION_HEADER,
      credentials: 'same-origin',
    }).catch(() => null);
    if (!res?.ok) {
      accessToken = null;
      return false;
    }
    accessToken = ((await res.json()) as { accessToken: string | null }).accessToken;
    return accessToken !== null;
  };
  refreshing ??= (
    navigator.locks ? navigator.locks.request('haydar-store-refresh', once) : once()
  ).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export interface CallOptions {
  body?: unknown;
  /** Organization to act in; defaults to the chosen one. Null: none. */
  org?: string | null;
  ifMatch?: number;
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
  let body: string | FormData | undefined;
  // A file upload (payment proof) goes as multipart; the browser sets its boundary.
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body });
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'No connection to the server. Check the internet and try again.',
    );
  }
  if (res.status === 401 && !retried && !path.startsWith('/auth/') && (await refresh()))
    return api<T>(method, path, opts, true);
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as {
    error?: { code: string; message: string; fields?: Record<string, string[]> };
  } | null;
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(
      res.status,
      e?.code ?? 'ERROR',
      e?.message ?? 'Something went wrong. Try again.',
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
  action: 'login' | 'register' | 'logout',
  body?: unknown,
): Promise<void> {
  const res = await fetch(withBase(`/session/${action}`), {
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
