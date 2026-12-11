// Decided 2026-12-11 (owner): Today offers to connect Telegram. Needs pnpm dev and demo data
// (node scripts/demo-data.mjs); the server has no bot here, so the status is stubbed.
const { chromium } = require('playwright');
const { signIn } = require('./sign-in.cjs');
const OUT = process.env.SHOTS_DIR ?? require('node:os').tmpdir();
const W = process.env.WEB_URL ?? 'http://localhost:3000';
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/api/v1/me/telegram', (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({
          json: {
            available: true,
            connected: false,
            username: null,
            botUsername: 'haydar_inc_bot',
            connectedAt: null,
          },
        })
      : r.continue(),
  );
  await signIn(p, W, 'admin@sunrise.test');
  await p.waitForSelector('[data-testid=telegram-prompt]', { timeout: 90000 });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}/53-bakery-telegram-phone.png` });
  await p.setViewportSize({ width: 1280, height: 860 });
  await p.screenshot({ path: `${OUT}/53b-bakery-telegram.png` });
  await p.click('[data-testid=telegram-prompt-later]');
  await p.waitForSelector('[data-testid=telegram-prompt]', { state: 'detached' });
  await p.reload();
  await p.waitForTimeout(3000);
  if (await p.locator('[data-testid=telegram-prompt]').count()) throw new Error('came back');
  // Settings still connects through the shared hook.
  await p.goto(`${W}/app/settings`);
  await p.waitForSelector('button:has-text("Connect Telegram")', { timeout: 90000 });
  console.log('OK', errors);
  await b.close();
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
