/**
 * Browser check of Handheld Checkout end to end (docs/client/MANUAL.md), against a running API,
 * market-web (the store app) and client-web (served under CLIENT_BASE_PATH, e.g. /client):
 *
 * a store is set up through the API; a client opens the store's QR link, signs up, joins, scans a
 * barcode and a scale label, taps a menu item, pays by transfer and says "I have sent it"; staff
 * approve the transfer in the store app; the client shows the QR pass; staff scan it in the store
 * app's Scan and see green; a second scan of the same pass is refused as used.
 */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const API = `${process.env.API_URL ?? 'http://localhost:3001'}/api/v1`;
const STORE = process.env.MARKET_WEB_URL ?? 'http://localhost:3100';
const CLIENT = process.env.CLIENT_WEB_URL ?? 'http://localhost:3200/client';
const OUT = process.env.SHOTS_DIR ?? '/tmp';
const stamp = Date.now();
const PASSWORD = 'Password123!';
const COLA = '8801234567893';
const LABEL = '2000070119006'; // scale item 0007, 11,900 won

async function call(method, path, { token, org, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (org) headers['X-Organization-Id'] = org;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

async function setUpStore() {
  const email = `owner${stamp}@test.local`;
  const reg = await call('POST', '/auth/register', {
    body: { name: 'Store Owner', email, password: PASSWORD },
  });
  const token = reg.tokens.accessToken;
  const { organization } = await call('POST', '/organizations', {
    token,
    body: { name: `Halal Mart ${stamp % 100000}`, type: 'contractor' },
  });
  const org = organization.id;
  const as = (method, path, body) => call(method, path, { token, org, body });
  const product = (b) => as('POST', '/market/products', b);
  const form = new FormData();
  form.append(
    'file',
    new Blob([readFileSync(join(__dirname, '../public/logo.png'))], { type: 'image/png' }),
    'samsa.png',
  );
  const { imageKey } = await call('POST', '/market/product-images', { token, org, form });
  // Decided 2026-12-10 (owner): the store's logo shows round at the top of the client app.
  await call('POST', '/market/profile/logo', { token, org, form });
  await product({ name: 'Cola 500 ml', anchorPrice: 2000, barcodes: [{ barcode: COLA }] });
  await product({ name: 'Beef leg', barcodes: [{ barcode: '0007' }] });
  const samsa = await product({ name: 'Samsa', anchorPrice: 3000, imageKey });
  await as('PUT', '/checkout/settings', {
    bankName: 'KB국민은행',
    accountNumber: '123456-01-234567',
    accountHolder: 'Halal Mart',
    autoApproveTransfers: false,
    // Decided 2026-12-15 (owner): stores scan only inside the store by default. The browser here
    // has no location, so this test store allows scanning from anywhere.
    scanAnywhere: true,
  });
  await as('PUT', '/checkout/menu', { productIds: [samsa.id] });
  // Decided 2027-01-01 (owner): an app-only price takes turns with the greeting in the top bar.
  const halva = await product({ name: 'Halva', anchorPrice: 5000 });
  await as('POST', '/checkout/app-prices', { productId: halva.id, price: 4000 });
  const { link } = await as('POST', '/checkout/link');
  return { email, org, link };
}

(async () => {
  const store = await setUpStore();
  // Locally, point PLAYWRIGHT_CHROMIUM_PATH at an installed Chromium; CI installs Playwright's own.
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
  const errors = [];
  const shot = (page, name) =>
    page.screenshot({ path: `${OUT}/client-${name}.png`, fullPage: true });

  // --- The client, on a phone -------------------------------------------------------------
  const cctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const c = await cctx.newPage();
  c.on('pageerror', (e) => errors.push(`client: ${e.message}`));
  // Decided 2026-12-15 (owner, guest mode): the poster opens the store as a guest first.
  await c.goto(`${CLIENT}/join/${store.org}/${store.link.token}?src=qr`);
  await c.waitForSelector('[data-testid=guest-scan]');
  await shot(c, '01-guest-scan');
  await c.click('[data-testid=guest-note] button');
  await c.waitForSelector('[data-testid=sign-in-sheet]');
  await c.click('[data-testid=guest-sign-up]');
  await c.waitForURL('**/signup**');
  await c.fill('input[name=name]', 'Aziz Client');
  await c.fill(
    'input[name=phone]',
    `010-${String(stamp).slice(-8, -4)}-${String(stamp).slice(-4)}`,
  );
  await c.fill('input[name=email]', `aziz${stamp}@client.test`);
  await c.fill('input[name=password]', PASSWORD);
  await shot(c, '02-sign-up');
  await c.click('[data-testid=sign-up]');
  // Back on the join page, now signed in.
  await c.waitForSelector('[data-testid=join]');
  await c.click('[data-testid=join]');
  await c.waitForURL('**/app/scan**');
  await c.waitForSelector('[data-testid=menu]');

  // Decided 2027-01-01 (owner): the greeting first, then the app-only price, which opens the page
  // with all of them.
  if (await c.locator('[data-testid=bar-deal]').count())
    throw new Error('the greeting should show before the first app-only price');
  await c.waitForSelector('[data-testid=bar-deal]:has-text("Halva")', { timeout: 15_000 });
  await c.click('[data-testid=bar-deal]:has-text("Halva")');
  await c.waitForSelector('[data-testid=deal-card]:has-text("₩4,000")');
  if (!(await c.locator('[data-testid=deal-card]').innerText()).includes('20%'))
    throw new Error('the app-only price should say how much is off');
  await shot(c, '15-app-only-prices');
  await c.click('[data-testid=bar-back]');
  await c.waitForURL('**/app/scan**');
  await c.waitForSelector('[data-testid=menu]');

  /** A store's own Scan: the field for a barcode or a pass. */
  const typeCode = async (page, code) => {
    const box = page.locator('input[aria-label=Barcode]');
    await box.fill(code);
    await box.press('Enter');
  };
  // Owner, 2027-01-01: in HayPay a barcode that will not scan is typed to the AI manager.
  const askCode = async (code, answer, adds) => {
    await c.click('[data-testid=ai-manager]');
    await c.fill('[data-testid=ask-input]', code);
    await c.press('[data-testid=ask-input]', 'Enter');
    if (adds) await c.click('[data-testid=ai-add]');
    await c.waitForSelector(`[data-testid=ai-says]:has-text("${answer}")`);
    await c.click('[data-testid=bar-back]');
    await c.waitForSelector('[data-testid=ai-manager]');
  };
  await askCode(COLA, 'Cola 500 ml', true);
  await askCode(LABEL, 'Beef leg', true);
  await c.click('[data-testid=menu-item]:has-text("Samsa")');
  await c.waitForSelector('[data-testid=cart-count]:has-text("3")');
  // A reload keeps the session (the refresh cookie lives under the base path) and the basket.
  await c.reload();
  await c.waitForSelector('[data-testid=cart-count]:has-text("3")');
  // Not sold in the app: said plainly, nothing added.
  await askCode('8800000000999', 'counter', false);
  // The store's logo is at the top; what was scanned is listed in the small window, newest first.
  await c.waitForSelector('[data-testid=store-logo]');
  if ((await c.locator('[data-testid=scanned-row]').count()) !== 3)
    throw new Error('the scanned window should list 3 lines');
  // Decided 2026-12-31 (owner): + adds one more without scanning again, and two quick taps add
  // two; a weighed pack has only −.
  const cola = c.locator('[data-testid=scanned-row]:has-text("Cola 500 ml")');
  const colaIs = (n) =>
    cola.locator(`[data-testid=scanned-qty]:text-is("${n}")`).waitFor({ timeout: 10_000 });
  await cola.locator('[data-testid=scanned-add]').click();
  await cola.locator('[data-testid=scanned-add]').click();
  await colaIs(3);
  await c.waitForSelector('[data-testid=basket-total]:has-text("₩20,900")');
  const beef = c.locator('[data-testid=scanned-row]:has-text("Beef leg")');
  if (await beef.locator('[data-testid=scanned-add]').count())
    throw new Error('a weighed pack must not have a +');
  await cola.locator('[data-testid=scanned-remove]').click();
  await colaIs(2);
  await cola.locator('[data-testid=scanned-remove]').click();
  await colaIs(1);
  await shot(c, '03-scan');

  await c.click('[data-testid=go-pay]');
  await c.waitForSelector('[data-testid=basket-line] >> nth=2');
  const total = (await c.textContent('[data-testid=pay-total]')).trim();
  if (total !== '₩16,900') throw new Error(`basket total ${total}, expected ₩16,900`);
  await c.click('[data-testid=way-transfer]');
  await shot(c, '04-basket');
  await c.click('[data-testid=pay]');
  await c.waitForSelector('[data-testid=transfer]');
  await c.click('[data-testid=copy-account]');
  const copied = await c.evaluate(() => navigator.clipboard.readText());
  if (copied !== 'KB국민은행 123456-01-234567') throw new Error(`copied "${copied}"`);
  // Decided 2026-12-10 (owner): "I have sent it" waits for a screenshot of the transfer.
  if (!(await c.isDisabled('[data-testid=sent]')))
    throw new Error('"I have sent it" works without a screenshot');
  await c.fill('[data-testid=sender-name]', 'AZIZ CLIENT');
  await c.setInputFiles('[data-testid=proof-input]', {
    name: 'transfer.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await c.waitForSelector('[data-testid=proof-chosen]');
  await shot(c, '05-transfer');
  await c.click('[data-testid=sent]');
  await c.waitForSelector('[data-testid=waiting]');
  await shot(c, '06-waiting');

  // --- Staff, in the store app --------------------------------------------------------------
  const sctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const s = await sctx.newPage();
  s.on('pageerror', (e) => errors.push(`store: ${e.message}`));
  await s.goto(`${STORE}/login`);
  await s.fill('input[type=email]', store.email);
  await s.fill('input[type=password]', PASSWORD);
  await s.click('button:has-text("Sign in")');
  await s.waitForURL('**/app**');
  await s.goto(`${STORE}/app/checkout`);
  await s.waitForSelector('[data-testid=transfer-row] [data-testid=transfer-proof]');
  if (!(await s.textContent('[data-testid=transfer-row]')).includes('AZIZ CLIENT'))
    throw new Error('staff do not see the sender name');
  await shot(s, '07-store-transfers');
  await s.click('[data-testid=approve-transfer]');
  await s.waitForSelector('[data-testid=transfer-row]', { state: 'detached' });

  // --- The client sees Paid and shows the pass ------------------------------------------------
  await c.waitForSelector('[data-testid=show-pass]', { timeout: 15_000 });
  await c.click('[data-testid=show-pass]');
  await c.waitForSelector('[data-testid=pass-qr] svg');
  const code = await c.getAttribute('[data-testid=pass-qr]', 'data-code');
  if (!code?.startsWith('HP1.')) throw new Error(`pass code ${code}`);
  await shot(c, '08-pass');

  // --- Staff scan it at the door ------------------------------------------------------------
  await s.goto(`${STORE}/app/scan`);
  await typeCode(s, code);
  await s.waitForSelector('[data-testid=pass-result]');
  if ((await s.getAttribute('[data-testid=pass-result]', 'data-valid')) !== 'yes')
    throw new Error(`first scan not green: ${await s.textContent('[data-testid=pass-result]')}`);
  await shot(s, '09-store-pass-green');
  await s.goto(`${STORE}/app/scan`);
  await typeCode(s, code);
  await s.waitForSelector('[data-testid=pass-result]');
  if ((await s.getAttribute('[data-testid=pass-result]', 'data-valid')) !== 'no')
    throw new Error('second scan of the same pass was not refused');
  await shot(s, '10-store-pass-used');

  // The pass closes by itself and the purchase reads Checked.
  await c.waitForSelector('[data-testid=checked-note]', { timeout: 15_000 });
  await shot(c, '11-checked');

  // --- The client asks for a refund; an admin approves it (decided 2026-12-10) -----------------
  await c.click('[data-testid=refund-ask]');
  await c.fill('[data-testid=refund-reason]', 'The cola was flat');
  await c.fill('[data-testid=refund-account]', 'KB 123-45-6789 AZIZ CLIENT');
  await shot(c, '11b-refund-ask');
  await c.click('[data-testid=refund-send]');
  await c.waitForSelector('[data-testid=refund-cancel]');
  s.on('dialog', (d) => void d.accept());
  await s.goto(`${STORE}/app/checkout?tab=refunds`);
  await s.waitForSelector('[data-testid=refund-request]:has-text("The cola was flat")');
  if (!(await s.textContent('[data-testid=refund-request]')).includes('KB 123-45-6789'))
    throw new Error('staff do not see the refund account');
  await shot(s, '11c-store-refunds');
  await s.click('[data-testid=refund-approve]');
  await s.waitForSelector('[data-testid=refund-request]', { state: 'detached' });
  await c.reload();
  await c.waitForSelector('[data-testid=purchase-status][data-status=refunded]');
  await shot(c, '11d-refunded');

  // --- The client writes to the store; staff answer (decided 2026-12-10) ----------------------
  await c.goto(`${CLIENT}/app/stores/${store.org}`);
  await c.click('[data-testid=store-chat]');
  await c.fill('[data-testid=chat-input]', 'Is there fresh samsa tomorrow?');
  await c.click('[data-testid=chat-send]');
  await c.waitForSelector('[data-testid=message]:has-text("fresh samsa")');
  await s.goto(`${STORE}/app/checkout?tab=messages`);
  await s.waitForSelector('[data-testid=chat-row]:has-text("fresh samsa")');
  await shot(s, '11e-store-messages');
  await s.click('[data-testid=chat-row]');
  await s.fill('[data-testid=chat-input]', 'Yes, from 9 am.');
  await s.click('[data-testid=chat-send]');
  await s.waitForSelector('[data-testid=message]:has-text("from 9 am")');
  await shot(s, '11f-store-chat');
  await c.waitForSelector('[data-testid=message]:has-text("from 9 am")', { timeout: 15_000 });
  await shot(c, '11g-client-chat');
  await c.click('[data-testid=tab-purchases]');
  await c.waitForSelector('[data-testid=purchase-row]');
  await c.click('[data-testid=tab-coupons]');
  await c.waitForSelector('h1:has-text("Coupons")');
  await c.click('[data-testid=tab-settings]');
  await c.waitForSelector('[data-testid=sign-out]');
  await shot(c, '12-settings');

  // Issue 139: signed in with no store yet, the basket asks to join one instead of crashing.
  // The password has 8 characters, the shortest one allowed (owner, 2026-12-28).
  const nctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  const n = await nctx.newPage();
  n.on('pageerror', (e) => errors.push(`client with no store: ${e.message}`));
  const noStore = [];
  n.on('request', (r) => {
    if (/\/client\/stores\/(\/?basket)?$/.test(new URL(r.url()).pathname)) noStore.push(r.url());
  });
  // A guest sees one back arrow there, not two.
  await n.goto(`${CLIENT}/app/basket`);
  await n.waitForSelector('[data-testid=guest-locked]');
  await n.waitForSelector('[data-testid=bar-back]');
  if ((await n.getByRole('link', { name: 'Back', exact: true }).count()) !== 1)
    throw new Error('a guest on the basket should see one back arrow');
  await shot(n, '13-guest-basket');
  await n.goto(`${CLIENT}/signup`);
  await n.fill('input[name=name]', 'New Client');
  const other = String(stamp + 1);
  await n.fill('input[name=phone]', `010-${other.slice(-8, -4)}-${other.slice(-4)}`);
  await n.fill('input[name=password]', 'Pass123!');
  await n.click('[data-testid=sign-up]');
  await n.waitForURL('**/app/**');
  await n.goto(`${CLIENT}/app/basket`);
  await n.waitForSelector('[data-testid=basket-no-store]');
  await shot(n, '14-basket-no-store');
  if (noStore.length) throw new Error(`asked for a basket with no store: ${noStore.join(', ')}`);

  await browser.close();
  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`);
  console.log('client e2e: OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
