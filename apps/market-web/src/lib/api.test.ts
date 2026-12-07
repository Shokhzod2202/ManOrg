import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessStale, api, ApiError, session, sessionCall, shownData, SIGNED_OUT } from './api';

/** A JWT-shaped token that runs out `inSec` seconds from now (only the payload matters here). */
const token = (inSec: number) =>
  `h.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + inSec })).toString('base64url')}.s`;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let events: string[];
let calls: { url: string; auth: string | undefined }[];

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const h = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, auth: h.Authorization });
      return handler(url);
    }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  events = [];
  calls = [];
  vi.stubGlobal('window', {
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    dispatchEvent: (e: Event) => events.push(e.type),
  });
  vi.stubGlobal('navigator', {});
});
afterEach(() => {
  session.setAccess(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('session renewal (store app sign-out fix)', () => {
  it('renews a token about to run out before the call, so the call is not refused', async () => {
    session.setAccess(token(20));
    const fresh = token(900);
    stubFetch((url) =>
      url === '/session/refresh' ? json(200, { accessToken: fresh }) : json(200, { ok: true }),
    );
    await expect(api('GET', '/orders')).resolves.toEqual({ ok: true });
    expect(calls.map((c) => c.url)).toEqual(['/session/refresh', '/api/v1/orders']);
    expect(calls[1]!.auth).toBe(`Bearer ${fresh}`);
    expect(accessStale()).toBe(false);
  });

  it('retries the call after a refused token is renewed', async () => {
    session.setAccess(token(900));
    let first = true;
    stubFetch((url) => {
      if (url === '/session/refresh') return json(200, { accessToken: token(900) });
      if (first) {
        first = false;
        return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
      }
      return json(200, { ok: true });
    });
    await expect(api('GET', '/orders')).resolves.toEqual({ ok: true });
    expect(events).toEqual([]);
  });

  it('signs out (event) when the server refuses the refresh cookie', async () => {
    session.setAccess(token(900));
    stubFetch((url) =>
      url === '/session/refresh'
        ? json(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in again.' } })
        : json(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }),
    );
    await expect(api('GET', '/orders')).rejects.toMatchObject({ status: 401 });
    expect(events).toEqual([SIGNED_OUT]);
    expect(session.access()).toBeNull();
  });

  it('signs out when there is no refresh cookie at all', async () => {
    stubFetch((url) =>
      url === '/session/refresh'
        ? json(200, { accessToken: null })
        : json(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }),
    );
    await expect(api('GET', '/orders')).rejects.toBeInstanceOf(ApiError);
    expect(events).toEqual([SIGNED_OUT]);
  });

  it('keeps the session when renewal only fails for a moment (phone waking up)', async () => {
    session.setAccess(token(10));
    let tries = 0;
    stubFetch((url) => {
      if (url === '/session/refresh') {
        tries += 1;
        if (tries === 1) throw new TypeError('Load failed');
        return json(200, { accessToken: token(900) });
      }
      return json(200, { ok: true });
    });
    await expect(api('GET', '/orders')).resolves.toEqual({ ok: true });
    expect(tries).toBe(2);
    expect(events).toEqual([]);
  });

  it('says "no connection", not "sign in", when renewal cannot get through', async () => {
    session.setAccess(token(900));
    stubFetch((url) => {
      if (url === '/session/refresh') return json(502, {});
      return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
    });
    await expect(api('GET', '/orders')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
    expect(events).toEqual([]);
  });
});

describe('screens shown from memory', () => {
  it('forgets every screen when someone signs in, signs up or signs out', async () => {
    stubFetch(() => json(200, { accessToken: token(900) }));
    for (const action of ['login', 'register', 'logout'] as const) {
      shownData.set('org|load|[]', { items: ['private'] });
      await sessionCall(action, {});
      expect(shownData.size).toBe(0);
    }
  });

  it('forgets every screen when the session has ended', async () => {
    session.setAccess(token(900));
    shownData.set('org|load|[]', { items: ['private'] });
    stubFetch((url) =>
      url.includes('/session/refresh') ? json(401, {}) : json(401, { error: { code: 'X' } }),
    );
    await expect(api('GET', '/orders')).rejects.toBeInstanceOf(ApiError);
    expect(shownData.size).toBe(0);
  });
});
