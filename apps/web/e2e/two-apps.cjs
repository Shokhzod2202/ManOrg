/**
 * Decided 2026-12-29 (issue 140): a person who runs a store and a bakery goes between the two apps
 * without signing in again, and signing in to the Bakery app opens the bakery. Runs against the
 * real API and both built apps (ports 3001, 3000, 3100), each built with the other's address:
 *   NEXT_PUBLIC_STORE_APP_URL=http://localhost:3100 pnpm --filter @manorg/web build
 *   NEXT_PUBLIC_BAKERY_APP_URL=http://localhost:3000 pnpm --filter @manorg/market-web build
 *   node apps/web/e2e/two-apps.cjs
 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const API = process.env.API_URL ?? 'http://localhost:3001';
const BAKERY = process.env.BAKERY_URL ?? 'http://localhost:3000';
const STORE = process.env.STORE_URL ?? 'http://localhost:3100';
const PASSWORD = 'Password123!';

async function call(path, body, token) {
  const res = await fetch(`${API}/api/v1${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  assert.ok(res.ok, `${path}: ${res.status} ${await res.clone().text()}`);
  return res.json();
}

(async () => {
  const browser = await chromium.launch();
  const phone = { viewport: { width: 390, height: 844 }, locale: 'en-US' };
  const email = `two.apps.${Date.now()}@test.local`;
  const { tokens } = await call('/auth/register', { name: 'Two Shops', email, password: PASSWORD });
  const made = (name, type) => call('/organizations', { name, type }, tokens.accessToken);
  const store = (await made('Corner Mart', 'contractor')).organization.id;
  await made('Morning Bakery', 'provider');
  // The store was opened last: before, this sent the person out of the Bakery app at sign-in.
  await fetch(`${API}/api/v1/me/last-organization`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokens.accessToken}`,
    },
    body: JSON.stringify({ organizationId: store }),
  });

  const fill = async (page) => {
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  };
  const inBakery = async (page, name) => {
    await page.waitForURL(`${BAKERY}/app`);
    await page.getByText(name).locator('visible=true').first().waitFor();
    assert.ok(!page.url().includes('signin='), 'the code is off the address');
  };

  // 1. Signing in to the Bakery app opens the bakery.
  let ctx = await browser.newContext(phone);
  let page = await ctx.newPage();
  await page.goto(`${BAKERY}/login`);
  await fill(page);
  await inBakery(page, 'Morning Bakery');
  console.log('ok  signing in to the Bakery app opens the bakery');

  // 2. From there to the store, signed in, and back with Open in Organization management.
  await page.getByRole('button', { name: /Switch organization/ }).click();
  await page.getByRole('menuitemradio', { name: /Corner Mart/ }).click();
  await page.waitForURL(`${STORE}/app`);
  await page.getByText('Corner Mart').locator('visible=true').first().waitFor();
  assert.ok(!page.url().includes('signin='));
  console.log('ok  the Bakery app opens the store, signed in');
  await page.goto(`${STORE}/app/organization`);
  const row = page.getByTestId('my-organizations').locator('.list-row', { hasText: 'Morning' });
  if (process.env.SHOTS_DIR) {
    await row.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/my-organizations.png` });
  }
  await row.getByRole('button', { name: 'Open', exact: true }).click();
  await inBakery(page, 'Morning Bakery');
  console.log('ok  Open in Organization management opens the bakery');
  await ctx.close();

  // 3. A new producer, made while signed in to the store app only, opens on its Today.
  ctx = await browser.newContext(phone);
  page = await ctx.newPage();
  await page.goto(`${STORE}/login`);
  await fill(page);
  await page.waitForURL(/\/app$/);
  await page.goto(`${STORE}/signup?type=provider`);
  await page.getByLabel('Business name').fill('Evening Bakery');
  await page.getByTestId('signup-submit').click();
  await inBakery(page, 'Evening Bakery');
  await page.reload();
  await inBakery(page, 'Evening Bakery');
  console.log('ok  a new producer opens in the Bakery app, signed in');
  await ctx.close();

  // 4. A link with a code from another site signs nobody in.
  const again = await call('/auth/login', { email, password: PASSWORD });
  const { code } = await call('/me/session-handoff', {}, again.tokens.accessToken);
  ctx = await browser.newContext(phone);
  page = await ctx.newPage();
  await page.goto(`${BAKERY}/app#signin=${again.user.id}.${code}`);
  await page.getByRole('link', { name: 'Sign in' }).first().waitFor();
  assert.ok(!page.url().includes('signin='));
  console.log('ok  a code from anywhere else is ignored');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
