// Roadmap "Move hosting": an hourly check from outside that the system really works. It opens the
// apps, signs in, places a test order from a test store to a test distributor, sees it arrive at
// the distributor, and cancels it. Decision: docs/decisions/2026-12-30-health-check.md.
//   HEALTH_URL=https://example.com HEALTH_EMAIL=... HEALTH_PASSWORD=... node scripts/health-check.mjs
//
// The account is an admin of exactly two organizations, a store and a distributor, whose names both
// start with "Health check". With anything else it stops before it places an order, so it can never
// order from or for a real business. It prints step names only: the log of a public repository is
// public.
import { pathToFileURL } from 'node:url';

const NAME = 'Health check';
/** Far enough ahead that no "today" rule or cut-off time matters. */
const DAYS_AHEAD = 14;
const LIMIT_MS = 20_000;

const day = (offset) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    Date.now() + offset * 86_400_000,
  );

/** One round. Throws with the name of the step that failed. */
export async function healthCheck({ url, email, password, pages = [], log = console.log }) {
  const base = url.replace(/\/+$/, '');
  let session = null;
  const step = async (name, fn) => {
    const start = Date.now();
    try {
      const result = await fn();
      log(`ok    ${name} (${Date.now() - start} ms)`);
      return result;
    } catch (e) {
      // A sentence written below, or the status; never a body, which may hold names.
      throw new Error(`${name}: ${e.name === 'TimeoutError' ? 'no answer in 20 s' : e.message}`, {
        cause: e,
      });
    }
  };
  const call = async (method, path, { org, body, version } = {}) => {
    const r = await fetch(`${base}/api/v1${path}`, {
      method,
      signal: AbortSignal.timeout(LIMIT_MS),
      headers: {
        ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
        ...(org ? { 'X-Organization-Id': org } : {}),
        ...(version !== undefined ? { 'If-Match': String(version) } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    const text = await r.text();
    return text ? JSON.parse(text) : null;
  };

  for (const path of pages)
    await step(`page ${path}`, async () => {
      const r = await fetch(base + path, { signal: AbortSignal.timeout(LIMIT_MS) });
      if (!r.ok) throw new Error(`answered ${r.status}`);
      if (!(r.headers.get('content-type') ?? '').includes('text/html')) throw new Error('no page');
    });
  await step('API answers', () => call('GET', '/health'));
  session = (
    await step('sign in', () => call('POST', '/auth/login', { body: { email, password } }))
  ).tokens;
  try {
    const { store, supplier } = await step('only the two test organizations', async () => {
      const mine = (await call('GET', '/me')).memberships.filter((m) => m.status === 'active');
      const of = (type) =>
        mine.find((m) => m.role === 'admin' && m.organization.type === type)?.organization;
      const found = { store: of('contractor'), supplier: of('distributor') };
      if (mine.length !== 2 || !found.store || !found.supplier)
        throw new Error('the account must be admin of one test store and one test distributor');
      if (![found.store, found.supplier].every((o) => o.name.startsWith(NAME)))
        throw new Error(`both organizations must have a name that starts with "${NAME}"`);
      return { store: found.store.id, supplier: found.supplier.id };
    });
    const cancel = async (id) => {
      const { version } = await call('GET', `/orders/${id}`, { org: supplier });
      return call('PUT', `/orders/${id}/lines`, { org: supplier, version, body: { lines: [] } });
    };
    const open = async () =>
      (
        await call('GET', `/orders?from=${day(0)}&to=${day(DAYS_AHEAD + 1)}`, { org: supplier })
      ).items.filter((o) => o.status === 'placed');
    await step('clear what an interrupted check left', async () => {
      for (const o of await open()) await cancel(o.id);
    });
    const order = await step('place an order', async () => {
      const catalog = await call('GET', `/catalog?provider_id=${supplier}`, { org: store });
      if (!catalog.items.length) throw new Error('the test distributor has no product');
      return call('POST', '/orders', {
        org: store,
        body: {
          providerId: supplier,
          deliveryDate: day(DAYS_AHEAD),
          lines: [{ productId: catalog.items[0].id, quantity: 1 }],
        },
      });
    });
    try {
      await step('the distributor sees it', async () => {
        if (!(await open()).some((o) => o.id === order.id)) throw new Error('not in the list');
      });
    } finally {
      await step('cancel it', async () => {
        if ((await cancel(order.id)).status !== 'cancelled') throw new Error('still open');
      });
    }
  } finally {
    await call('POST', '/auth/logout', { body: { refreshToken: session.refreshToken } }).catch(
      () => {},
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { HEALTH_URL: url, HEALTH_EMAIL: email, HEALTH_PASSWORD: password } = process.env;
  if (!url || !email || !password) {
    console.error('Set HEALTH_URL, HEALTH_EMAIL and HEALTH_PASSWORD.');
    process.exit(2);
  }
  const pages = (process.env.HEALTH_PAGES ?? '/,/client,/bakery').split(',').filter(Boolean);
  // A second try after two minutes, so a restart during a deploy does not raise an alarm.
  for (let round = 1; ; round++) {
    try {
      await healthCheck({ url, email, password, pages });
      console.log('Everything works.');
      break;
    } catch (e) {
      console.error(`FAIL  ${e.message}`);
      if (round === 2) process.exit(1);
      console.log('Trying again in 2 minutes.');
      await new Promise((r) => setTimeout(r, 120_000));
    }
  }
}
