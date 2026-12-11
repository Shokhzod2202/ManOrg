/**
 * Decided 2026-12-11 (owner): browser check of joining an organization at sign-up, the waiting
 * page, approval opening the store by itself, and My organizations with Leave.
 * Needs the API (with a system admin, ADMIN_EMAIL) and market-web running, and a store named
 * JOIN_ORG (default "Itaewon Halal Mart").
 */
const { chromium } = require('playwright');
const BASE = process.env.MARKET_WEB_URL ?? 'http://localhost:3100';
const API = process.env.API_URL ?? 'http://localhost:3001/api/v1';
const OUT = process.env.SHOTS_DIR ?? '/tmp';
const ORG = process.env.JOIN_ORG ?? 'Itaewon Halal Mart';

async function call(method, path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${await res.text()}`);
  return res.json();
}

(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
  const email = `joiner${Date.now()}@test.local`;

  await p.goto(`${BASE}/login`);
  await p.click('[data-testid=login-join]');
  await p.waitForSelector('text=First your account');
  await p.fill('label:has-text("Your name") input', 'New Cashier');
  await p.fill('input[type=email]', email);
  await p.fill('input[type=password]', 'Password123!');
  await shot('j1-signup-join');
  await p.click('[data-testid=signup-submit]');
  await p.fill('[data-testid=org-search-input]', ORG);
  await p.waitForSelector('[data-testid=ask-to-join]');
  await shot('j1b-find');
  await p.click('[data-testid=ask-to-join] >> nth=0');
  await p.waitForSelector('[data-testid=waiting-note]');
  await shot('j2-settings-waiting');
  await p.click('.noorg-links a:has-text("Home")');
  await p.waitForSelector('[data-testid=pending-requests]');
  await shot('j3-waiting-home');
  await p.click('.noorg-links a:has-text("More")');
  await p.waitForSelector('text=Create an organization');

  // A system admin gives the access (as an admin approving would).
  const admin = await call('POST', '/auth/login', null, {
    email: process.env.ADMIN_EMAIL ?? 'sysadmin@test.local',
    password: process.env.ADMIN_PASSWORD ?? 'Password123!',
  });
  const tok = admin.tokens.accessToken;
  const me = await call('POST', '/auth/login', null, { email, password: 'Password123!' });
  const mine = await call('GET', '/me/organizations', me.tokens.accessToken);
  const asked = mine.items.find((m) => m.status === 'pending').organization.id;
  const users = await call('GET', `/platform-admin/users?q=${encodeURIComponent(email)}`, tok);
  await call('POST', `/platform-admin/organizations/${asked}/access`, tok, {
    userId: users.items[0].id,
    role: 'employee',
    reason: 'e2e check',
  });
  await p.click('.noorg-links a:has-text("Home")');
  // The waiting page checks every 20 seconds; the store opens by itself.
  await p.waitForSelector('.tabbar', { timeout: 45000 });
  await p.goto(`${BASE}/app/organization`);
  await p.waitForSelector('[data-testid=my-organizations] .list-row');
  await shot('j4-my-organizations');
  await p.click('[data-testid=org-menu] >> nth=0');
  await shot('j5-org-menu');
  p.once('dialog', (d) => d.accept());
  await p.click('text=Leave the organization');
  await p.waitForSelector('[data-testid=no-org]', { timeout: 20000 });
  await shot('j6-after-leave');
  console.log(errors.length ? `ERRORS ${JSON.stringify(errors)}` : 'OK []');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
