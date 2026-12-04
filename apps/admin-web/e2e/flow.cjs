/** Browser check of the admin console; run after apps/market-web/e2e/flow.cjs, with a system admin account. */
const { chromium } = require('playwright');
const BASE = process.env.ADMIN_WEB_URL ?? 'http://localhost:3200';
const OUT = process.env.SHOTS_DIR ?? '/tmp';
(async () => {
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
  await p.goto(BASE);
  await p.fill('input[type=email]', process.env.ADMIN_EMAIL ?? 'sysadmin@test.local');
  await p.fill('input[type=password]', process.env.ADMIN_PASSWORD ?? 'Password123!');
  await p.click('button:has-text("Sign in")');
  await p.waitForSelector('text=New accounts, 30 days');
  await shot('a1-overview');
  await p.click('nav >> text=Plans');
  await p.fill('label:has-text("Code") input', 'pro');
  await p.fill('label:has-text("Name") input', 'Pro');
  await p.fill('label:has-text("Price a month") input', '49000');
  await p.fill('textarea', 'Inventory\nPrice tiers\nAI keys');
  await p.click('button:has-text("Save plan")');
  await p.waitForSelector('h3:has-text("Pro")');
  await p.click('nav >> text=Organizations');
  await p.click('a:has-text("Itaewon Halal Mart")');
  await p.waitForSelector('text=Subscription');
  await p.selectOption('select >> nth=0', { label: 'Pro' });
  await p.selectOption('select >> nth=1', 'active');
  await p.click('button:has-text("Change subscription")');
  await p.waitForSelector('text=₩49,000 a month · active');
  await shot('a2-org');
  await p.click('nav >> text=Announcements and ads');
  await p.fill('label:has-text("Title") input', 'Maintenance on Sunday');
  await p.fill(
    'label:has-text("Message") textarea',
    'The app is down from 02:00 to 03:00 on Sunday.',
  );
  await p.check('label:has-text("Stores") input');
  await p.click('button:has-text("Save as draft")');
  await p.click('button:has-text("Publish")');
  await p.waitForSelector('text=Withdraw');
  await shot('a3-announcements');
  await p.click('nav >> text=Access log');
  await p.waitForSelector('text=subscription.set');
  await shot('a4-access-log');
  console.log('OK', errors);
  await browser.close();
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
