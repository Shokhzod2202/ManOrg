import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  COPY_MAX_AGE_MS,
  createClient,
  createCopies,
  createOutbox,
  type CopyRow,
  type Job,
  REFRESH_TIMEOUT_MS,
  REFRESH_WAITS_MS,
  TooOld,
} from './index';

const jwt = (seconds: number) =>
  `x.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + seconds })).toString('base64url')}.y`;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pair = (n: number, seconds = 900) => ({
  tokens: { accessToken: jwt(seconds), refreshToken: `r${n}` },
});

function setup(answer: (url: string, init: RequestInit) => Promise<Response> | Response) {
  let token: string | null = 'r0';
  const calls: { url: string; init: RequestInit }[] = [];
  const out = vi.fn();
  const client = createClient({
    baseUrl: 'https://pay.example.com/',
    tokens: {
      read: async () => token,
      write: async (t) => void (token = t),
    },
    organization: () => 'org-1',
    onSignedOut: out,
    wait: async () => undefined,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return answer(url, init);
    }) as typeof fetch,
  });
  return { client, calls, out, token: () => token };
}

describe('the API client', () => {
  it('signs in, keeps the refresh token and sends the access token and organization', async () => {
    const s = setup((url) =>
      url.endsWith('/auth/login') ? json(200, pair(1)) : json(200, { a: 1 }),
    );
    await s.client.signIn('/auth/login', { email: 'a@b.c', password: 'x' });
    expect(s.token()).toBe('r1');
    expect(await s.client.get('/things')).toEqual({ a: 1 });
    const h = s.calls[1]!.init.headers as Record<string, string>;
    expect(s.calls[1]!.url).toBe('https://pay.example.com/api/v1/things');
    expect(h.Authorization).toMatch(/^Bearer x\./);
    expect(h['X-Organization-Id']).toBe('org-1');
    // Signing in never carries an organization.
    expect(
      (s.calls[0]!.init.headers as Record<string, string>)['X-Organization-Id'],
    ).toBeUndefined();
  });

  it('shares one refresh between calls made at the same time', async () => {
    let refreshes = 0;
    const s = setup((url, init) => {
      if (url.endsWith('/auth/refresh')) {
        refreshes += 1;
        return json(200, pair(refreshes));
      }
      return (init.headers as Record<string, string>).Authorization
        ? json(200, { ok: true })
        : json(401, { error: { code: 'UNAUTHENTICATED', message: 'no' } });
    });
    await Promise.all([s.client.get('/a'), s.client.get('/b'), s.client.get('/c')]);
    expect(refreshes).toBe(1);
    expect(s.token()).toBe('r1');
  });

  it('keeps the person signed in when a refresh gets no answer, and signs out only when refused', async () => {
    let mode: 'dead' | 'refused' = 'dead';
    const s = setup((url) => {
      if (!url.endsWith('/auth/refresh')) return json(401, {});
      if (mode === 'dead') throw new TypeError('network');
      return json(401, { error: { code: 'UNAUTHENTICATED', message: 'no' } });
    });
    await expect(s.client.get('/a')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
    expect(s.token()).toBe('r0');
    expect(s.out).not.toHaveBeenCalled();
    mode = 'refused';
    await expect(s.client.get('/a')).rejects.toMatchObject({ status: 401 });
    expect(s.token()).toBeNull();
    expect(s.out).toHaveBeenCalledTimes(1);
  });

  it('keeps every refresh try inside the server’s 10 seconds for a lost answer', () => {
    const tries = REFRESH_WAITS_MS.length + 1;
    const longest = tries * REFRESH_TIMEOUT_MS + REFRESH_WAITS_MS.reduce((a, b) => a + b, 0);
    // The last try must start, and be answered, before the time is over.
    expect(longest - REFRESH_TIMEOUT_MS).toBeLessThan(10_000);
  });

  it('hands back a file as its bytes, and still says a refusal', async () => {
    const s = setup((url) =>
      url.endsWith('/bill.pdf')
        ? new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 })
        : json(403, { error: { code: 'FORBIDDEN', message: 'Not allowed.' } }),
    );
    const file = await s.client.get<Uint8Array>('/bill.pdf', { bytes: true });
    expect([...file]).toEqual([37, 80, 68, 70]);
    await expect(s.client.get('/other.pdf', { bytes: true })).rejects.toThrow('Not allowed.');
  });

  it('gives the server’s error with its fields, and signs out even without a connection', async () => {
    const s = setup((url) => {
      if (url.endsWith('/auth/logout')) throw new TypeError('network');
      return json(400, {
        error: { code: 'VALIDATION_FAILED', message: 'No.', fields: { a: ['b'] } },
      });
    });
    await expect(s.client.post('/x', { a: 1 })).rejects.toMatchObject({
      status: 400,
      message: 'No.',
      fields: { a: ['b'] },
    });
    await s.client.signOut();
    expect(s.token()).toBeNull();
    expect(s.out).toHaveBeenCalledTimes(1);
  });
});

describe('saved copies', () => {
  function disk() {
    const rows = new Map<string, CopyRow>();
    return {
      rows,
      read: async (k: string) => rows.get(k) ?? null,
      write: async (k: string, r: CopyRow) => void rows.set(k, r),
      clear: async () => rows.clear(),
    };
  }

  it('never shows one person’s copy to another, and forgets all on clear', async () => {
    const store = disk();
    let who = 'ann';
    const c = createCopies(store, () => who);
    await c.write('stores', [1]);
    expect(await c.read('stores')).toMatchObject({ data: [1] });
    who = 'bob';
    expect(await c.read('stores')).toBeNull();
    who = 'ann';
    await c.clear();
    expect(await c.read('stores')).toBeNull();
    expect(store.rows.size).toBe(0);
  });

  it('reads the copy after the app was closed, unless it is too old or broken', async () => {
    const store = disk();
    let now = 1000;
    await createCopies(
      store,
      () => 'a',
      () => now,
    ).write('k', { n: 1 });
    const later = () =>
      createCopies(
        store,
        () => 'a',
        () => now,
      );
    expect(await later().read('k')).toEqual({ data: { n: 1 }, savedAt: 1000 });
    now += COPY_MAX_AGE_MS + 1;
    expect(await later().read('k')).toBeNull();
    store.rows.set('a|bad', { value: '{', savedAt: now });
    expect(await later().read('bad')).toBeNull();
  });
});

describe('work that waits for a signal', () => {
  function box(send: (j: Job<string>) => Promise<string>, saved: Job[] = [], now = () => 1000) {
    const disk = [...saved];
    let n = 0;
    const o = createOutbox<string, string>({
      send,
      newId: () => `k${(n += 1)}`,
      maxAgeMs: 5000,
      now,
      wait: async () => undefined,
      store: {
        all: async () => [...disk],
        add: async (j) => void disk.push(j),
        remove: async (id) =>
          void disk.splice(
            disk.findIndex((j) => j.id === id),
            1,
          ),
        clear: async () => void (disk.length = 0),
      },
    });
    return { o, disk };
  }
  const gone = () => Promise.reject(new ApiError(0, 'NETWORK', 'x'));

  it('waits without a signal, then goes out once each, in order, with the same key', async () => {
    let on = false;
    const sent: string[] = [];
    const { o, disk } = box((j) =>
      on ? (sent.push(`${j.id}:${j.body}`), Promise.resolve(j.body)) : gone(),
    );
    expect(await o.add('s', 'rice')).toEqual({ kind: 'waiting' });
    on = true;
    // Behind a waiting one: it waits its turn, although the signal is back.
    expect(await o.add('s', 'oil')).toEqual({ kind: 'waiting' });
    expect(disk.map((j) => j.body)).toEqual(['rice', 'oil']);
    const answers: string[] = [];
    await o.flush('s', (j, r) => answers.push(`${j.body} ${r.kind}`));
    expect(sent).toEqual(['k1:rice', 'k2:oil']);
    expect(answers).toEqual(['rice done', 'oil done']);
    expect(disk).toEqual([]);
    expect(o.list('s')).toEqual([]);
  });

  it('keeps new work at once while the ones before it are being tried', async () => {
    let answer: () => void = () => undefined;
    let slow = false;
    const { o } = box((j) => (slow ? new Promise((r) => (answer = () => r(j.body))) : gone()));
    await o.add('s', 'rice');
    slow = true;
    const flushed = o.flush('s', () => undefined);
    await new Promise((r) => setTimeout(r, 0));
    // The first is still on its way; the second does not wait for it.
    expect(await o.add('s', 'oil')).toEqual({ kind: 'waiting' });
    expect(o.list('s').map((j) => j.body)).toEqual(['rice', 'oil']);
    answer();
    await flushed;
    expect(o.list('s').map((j) => j.body)).toEqual(['oil']);
  });

  it('continues after the app was closed, and drops what is too old', async () => {
    const saved: Job[] = [
      { id: 'old', scope: 's', body: 'old', createdAt: 1000 },
      { id: 'new', scope: 's', body: 'new', createdAt: 7000 },
    ];
    const { o } = box(
      (j) => Promise.resolve(j.body),
      saved,
      () => 8000,
    );
    await o.load();
    const answers: [string, string, boolean][] = [];
    await o.flush('s', (j, r) =>
      answers.push([j.id, r.kind, r.kind === 'refused' && r.error instanceof TooOld]),
    );
    expect(answers).toEqual([
      ['old', 'refused', true],
      ['new', 'done', false],
    ]);
  });

  it('says a refusal at once, and lets the person take a waiting one off', async () => {
    const refused = new ApiError(404, 'NOT_FOUND', 'Product not found.');
    const { o } = box(() => Promise.reject(refused));
    expect(await o.add('s', 'x')).toEqual({ kind: 'refused', error: refused });
    const { o: p, disk } = box(gone);
    await p.add('s', 'a');
    await p.add('s', 'b');
    await p.drop('s', 'k1');
    expect(p.list('s').map((j) => j.body)).toEqual(['b']);
    await p.clear();
    expect(disk).toEqual([]);
  });
});
