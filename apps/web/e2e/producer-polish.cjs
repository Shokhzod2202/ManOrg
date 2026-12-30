/**
 * Issue 145: a bakery owner on New order lands on Orders with nothing refused; one product reads
 * "1 product"; the ingredient form marks what is required and says what is still needed. Runs
 * against the real API and the built app (ports 3001 and 3000):
 *   node apps/web/e2e/producer-polish.cjs
 */
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { chromium } = require('playwright');
const { signIn } = require('./sign-in.cjs');
const API = process.env.API_URL ?? 'http://localhost:3001';
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const OUT = process.env.SHOTS_DIR ?? join(__dirname, '../../../docs/producer-polish');

async function call(path, body, { token, org } = {}) {
  const res = await fetch(`${API}/api/v1${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(org ? { 'X-Organization-Id': org } : {}),
    },
    body: JSON.stringify(body),
  });
  assert.ok(res.ok, `${path}: ${res.status} ${await res.clone().text()}`);
  return res.json();
}

(async () => {
  const email = `polish.${Date.now()}@test.local`;
  const { tokens } = await call('/auth/register', {
    name: 'Baker',
    email,
    password: 'Password123!',
  });
  const token = tokens.accessToken;
  const made = await call(
    '/organizations',
    { name: 'Morning Bakery', type: 'provider' },
    { token },
  );
  await call(
    '/products',
    { name: 'Croissant', minutesPer10: 20 },
    { token, org: made.organization.id },
  );

  const browser = await chromium.launch();
  const page = await (
    await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      locale: 'en-US',
    })
  ).newPage();
  const refused = [];
  page.on('response', (r) => {
    if (r.url().includes('/api/v1/') && r.status() >= 400)
      refused.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await signIn(page, WEB, email);
  refused.length = 0;
  await page.goto(`${WEB}/app/orders/new`);
  await page.waitForURL(`${WEB}/app/orders`);
  await page.getByRole('heading', { name: 'Orders', exact: true }).first().waitFor();
  await page.waitForLoadState('networkidle');
  assert.deepEqual(refused, []);
  console.log('ok  New order sends a bakery owner to Orders, nothing refused');

  await page.goto(`${WEB}/app/products`);
  await page.getByText('1 product', { exact: true }).waitFor();
  console.log('ok  1 product');

  for (const theme of ['modern', 'classic', 'warm', 'night']) {
    await page.goto(`${WEB}/app/ingredients`);
    await page.evaluate((x) => {
      const root = document.documentElement;
      if (x === 'classic') root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', x);
    }, theme);
    await page.getByRole('button', { name: 'New ingredient' }).click();
    const need = page.getByTestId('still-needed');
    await need.getByText('Still needed: Name, Where it is bought').waitFor();
    const add = page.getByRole('button', { name: 'Add ingredient' });
    assert.ok(await add.isDisabled());
    await add.evaluate((b) => b.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: join(OUT, `ingredient-${theme}.png`) });
    await page.fill('#new-ingredient-name', 'Flour');
    await need.getByText('Still needed: Where it is bought').waitFor();
  }
  console.log('ok  the ingredient form says what is still needed');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
