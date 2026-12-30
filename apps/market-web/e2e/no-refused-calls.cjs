/**
 * Issue 141: no page asks the server for what the person may not read. Signs in as a store's owner,
 * Manager and staff and a distributor's owner and staff, opens every page of the app by its
 * address, and fails on any refused (403) call. Runs against the real API and the built app
 * (ports 3001 and 3100):
 *   node apps/market-web/e2e/no-refused-calls.cjs
 */
const assert = require('node:assert/strict');
const { readdirSync } = require('node:fs');
const { join, relative } = require('node:path');
const { chromium } = require('@playwright/test');
const API = `${process.env.API_URL ?? 'http://localhost:3001'}/api/v1`;
const APP = process.env.MARKET_WEB_URL ?? 'http://localhost:3100';
const PASSWORD = 'Password123!';
const run = Date.now();

async function call(method, path, { token, org, body, version } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(org ? { 'X-Organization-Id': org } : {}),
      ...(version ? { 'If-Match': String(version) } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${await res.clone().text()}`);
  return res.json();
}
async function person(key) {
  const email = `${key}.${run}@test.local`;
  const { tokens } = await call('POST', '/auth/register', {
    body: { name: key, email, password: PASSWORD },
  });
  return { key, email, token: tokens.accessToken };
}
async function owner(key, type) {
  const p = await person(key);
  const made = await call('POST', '/organizations', {
    token: p.token,
    body: { name: `${key} ${run}`, type },
  });
  return { ...p, org: made.organization.id };
}
async function hire(key, boss) {
  const p = await person(key);
  const applied = await call('POST', `/organizations/${boss.org}/applications`, { token: p.token });
  await call('POST', `/applications/${applied.id}/approve`, { token: boss.token, org: boss.org });
  return p;
}

/** Every page of the app without an id in its address. */
const APP_DIR = join(__dirname, '../src/app');
const pages = readdirSync(join(APP_DIR, 'app'), { recursive: true })
  .filter((f) => f.endsWith('page.tsx') && !f.includes('['))
  .map((f) => `/${relative(APP_DIR, join(APP_DIR, 'app', f)).replace(/\/?page\.tsx$/, '')}`)
  .sort();

(async () => {
  const store = await owner('store-owner', 'contractor');
  const wholesale = await owner('distributor-owner', 'distributor');
  const manager = await hire('store-manager', store);
  const { items } = await call('GET', '/members', { token: store.token, org: store.org });
  const m = items.find((x) => x.user.email === manager.email || x.user.name === manager.key);
  await call('PATCH', `/members/${m.id}`, {
    token: store.token,
    org: store.org,
    version: m.version,
    body: { manager: true },
  });
  const people = [
    store,
    manager,
    await hire('store-staff', store),
    wholesale,
    await hire('distributor-staff', wholesale),
  ];
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
  const results = await Promise.all(
    people.map(async (who) => {
      const page = await (
        await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' })
      ).newPage();
      const refused = [];
      let at = '/login';
      page.on('response', (r) => {
        if (r.status() === 403)
          refused.push(`${who.key} on ${at}: ${new URL(r.url()).pathname.replace(/^.*\/v1/, '')}`);
      });
      await page.goto(`${APP}/login`);
      await page.fill('input[type=email]', who.email);
      await page.fill('input[type=password]', PASSWORD);
      await page.click('button:has-text("Sign in")');
      await page.waitForURL('**/app');
      for (at of pages) {
        await page.goto(APP + at);
        await page.locator('nav.tabbar').waitFor();
        await page.waitForLoadState('networkidle');
      }
      at = '/app/payments/requests';
      await page.goto(APP + at);
      if (who !== wholesale)
        await page
          .waitForURL(`${APP}/app`, { timeout: 10_000 })
          .catch(() => refused.push(`${who.key} stays on ${at}`));
      return refused;
    }),
  );
  await browser.close();
  const refused = [...new Set(results.flat())];
  for (const r of refused) console.log(`refused  ${r}`);
  assert.equal(refused.length, 0, `${refused.length} problems`);
  console.log(`ok  ${people.length} people opened ${pages.length} pages, nothing refused`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
