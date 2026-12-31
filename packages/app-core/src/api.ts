/**
 * The API client of both phone apps (decided 2026-12-29, native apps plan). It follows the web
 * apps' client: the access token lives in memory only. The refresh token, which a browser keeps in
 * an httpOnly cookie, is kept in the phone's own secure storage (Keychain, Keystore).
 */
export interface TokenStore {
  read(): Promise<string | null>;
  write(token: string | null): Promise<void>;
}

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

/** No answer that says anything about the request: no connection, a busy or restarting server. */
export function transient(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true;
  if (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 500) return true;
  // A 404 that is not the API's own answer (a page shown while the server restarts).
  return e.status === 404 && e.code !== 'NOT_FOUND';
}

/**
 * `ok`: a new access token. `signed-out`: no refresh token, or the server refused it. `failed`: no
 * answer; the person is still signed in and the next try may work.
 */
export type RefreshResult = 'ok' | 'signed-out' | 'failed';

export interface CallOptions {
  body?: unknown;
  ifMatch?: number;
  /** Makes sending the same request again safe: the server takes it once. */
  idempotencyKey?: string;
  /** Acts in another organization than the chosen one; null for none. */
  org?: string | null;
  /** The answer is a file (a PDF): its bytes come back instead of JSON. */
  bytes?: boolean;
}

export interface ClientOptions {
  /** Without a trailing slash, e.g. https://pay.example.com */
  baseUrl: string | (() => string);
  tokens: TokenStore;
  /** The organization every call acts in (Haydar Systems); HayPay has none. */
  organization?: () => string | null;
  onSignedOut?: () => void;
  /** Translates the client's own three messages. */
  say?: (text: string) => string;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
}

/** Seconds before the access token runs out at which it is renewed ahead of time. */
const RENEW_AHEAD_MS = 60_000;
/** A request without an answer after this long counts as no connection. */
export const TIMEOUT_MS = 20_000;
/**
 * The server lets a refresh token be used again for 10 seconds, for an answer that got lost. The
 * tries stay inside that time, so weak signal never signs anyone out.
 */
export const REFRESH_TIMEOUT_MS = 3000;
export const REFRESH_WAITS_MS = [400, 1200];

/** When an access token runs out (ms since epoch), from its `exp` claim; null if unknown. */
export function accessExpiry(token: string | null): number | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

interface ErrorBody {
  error?: { code: string; message: string; fields?: Record<string, string[]> };
}

export type Client = ReturnType<typeof createClient>;

export function createClient(opts: ClientOptions) {
  const base = () =>
    `${(typeof opts.baseUrl === 'string' ? opts.baseUrl : opts.baseUrl()).replace(/\/+$/, '')}/api/v1`;
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const say = opts.say ?? ((text: string) => text);
  let access: string | null = null;
  let refreshing: Promise<RefreshResult> | null = null;

  const offline = () =>
    new ApiError(
      0,
      'NETWORK',
      say('No connection to the server. Check the internet and try again.'),
    );

  /** One request; a dead connection fails after `ms` instead of hanging the screen. */
  async function send(path: string, init: RequestInit, ms = TIMEOUT_MS): Promise<Response> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ms);
    try {
      return await doFetch(`${base()}${path}`, { ...init, signal: stop.signal });
    } catch {
      throw offline();
    } finally {
      clearTimeout(timer);
    }
  }

  async function signedOut(): Promise<RefreshResult> {
    access = null;
    await opts.tokens.write(null);
    opts.onSignedOut?.();
    return 'signed-out';
  }

  async function refreshOnce(): Promise<RefreshResult> {
    const token = await opts.tokens.read();
    if (!token) return signedOut();
    let res: Response;
    try {
      res = await send(
        '/auth/refresh',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: token }),
        },
        REFRESH_TIMEOUT_MS,
      );
    } catch {
      return 'failed';
    }
    if (res.status === 401) return signedOut();
    const data = (await res.json().catch(() => null)) as {
      tokens?: { accessToken: string; refreshToken: string };
    } | null;
    if (!res.ok || !data?.tokens) return 'failed';
    // The new refresh token is saved before it is used: the old one no longer works.
    await opts.tokens.write(data.tokens.refreshToken);
    access = data.tokens.accessToken;
    return 'ok';
  }

  /** A new access token. Calls at the same time share one refresh, since a token works once. */
  function refresh(): Promise<RefreshResult> {
    refreshing ??= (async () => {
      let result = await refreshOnce();
      for (const ms of REFRESH_WAITS_MS) {
        if (result !== 'failed') break;
        await wait(ms);
        result = await refreshOnce();
      }
      return result;
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  const stale = () => {
    const exp = accessExpiry(access);
    return exp === null || exp - Date.now() < RENEW_AHEAD_MS;
  };

  async function fail(res: Response): Promise<ApiError> {
    const e = ((await res.json().catch(() => null)) as ErrorBody | null)?.error;
    return new ApiError(
      res.status,
      e?.code ?? 'ERROR',
      e?.message ?? say('Something went wrong. Try again.'),
      e?.fields ?? {},
    );
  }

  async function call<T>(
    method: string,
    path: string,
    o: CallOptions = {},
    retried = false,
  ): Promise<T> {
    const open = path.startsWith('/auth/') || path.startsWith('/client/auth/');
    // A token that ran out while the phone slept is renewed before the call.
    if (!retried && !open && access && stale()) await refresh();
    const headers: Record<string, string> = {};
    if (access && !open) headers.Authorization = `Bearer ${access}`;
    const org = o.org === undefined ? (opts.organization?.() ?? null) : o.org;
    if (org) headers['X-Organization-Id'] = org;
    if (o.ifMatch !== undefined) headers['If-Match'] = `"${o.ifMatch}"`;
    if (o.idempotencyKey) headers['Idempotency-Key'] = o.idempotencyKey;
    let body: string | FormData | undefined;
    if (o.body instanceof FormData) body = o.body;
    else if (o.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(o.body);
    }
    const res = await send(path, { method, headers, body });
    if (res.status === 401 && !open && !retried) {
      const outcome = await refresh();
      if (outcome === 'ok') return call<T>(method, path, o, true);
      // Still signed in; only the renewal could not get through.
      if (outcome === 'failed') throw offline();
      throw new ApiError(401, 'UNAUTHENTICATED', say('Your session ended. Sign in again.'));
    }
    if (res.status === 401 && !open) await signedOut();
    if (!res.ok) throw await fail(res);
    if (res.status === 204) return undefined as T;
    if (o.bytes)
      return new Uint8Array(
        await res.arrayBuffer().catch(() => {
          throw offline();
        }),
      ) as T;
    return (await res.json().catch(() => {
      throw offline();
    })) as T;
  }

  return {
    refresh,
    hasAccess: () => access !== null,
    /** Renews the access token when it is missing or about to run out. */
    ensureFresh: (): Promise<RefreshResult> => (stale() ? refresh() : Promise.resolve('ok')),
    /** Signs in or up at a path that answers with tokens, and keeps them. */
    async signIn(path: string, body: unknown): Promise<void> {
      const data = await call<{ tokens: { accessToken: string; refreshToken: string } }>(
        'POST',
        path,
        { body, org: null },
      );
      await opts.tokens.write(data.tokens.refreshToken);
      access = data.tokens.accessToken;
    },
    /** Ends this phone's session. It works without a connection too: the token is forgotten. */
    async signOut(): Promise<void> {
      const token = await opts.tokens.read();
      access = null;
      await opts.tokens.write(null);
      if (token)
        await call('POST', '/auth/logout', { body: { refreshToken: token }, org: null }).catch(
          () => undefined,
        );
      opts.onSignedOut?.();
    },
    get: <T>(path: string, o?: CallOptions) => call<T>('GET', path, o),
    post: <T>(path: string, body?: unknown, o?: CallOptions) =>
      call<T>('POST', path, { ...o, body }),
    put: <T>(path: string, body?: unknown, o?: CallOptions) => call<T>('PUT', path, { ...o, body }),
    patch: <T>(path: string, body?: unknown, o?: CallOptions) =>
      call<T>('PATCH', path, { ...o, body }),
    del: <T>(path: string, o?: CallOptions) => call<T>('DELETE', path, o),
  };
}
