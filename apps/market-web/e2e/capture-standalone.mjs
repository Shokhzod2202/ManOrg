/**
 * 390×844 shots of the store, distributor and client tab bars.
 *
 *   *-inset.png        simulated 34px home indicator (Chromium cannot set env())
 *   *-standalone.png   iOS home-screen class, env() left at 0, so the 20px floor shows
 *
 *   node e2e/capture-standalone.mjs
 *
 * Market app on :3100, client app on :3200 (next dev).
 */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve(import.meta.dirname, '../../../docs/standalone-tab-bar');
const MARKET = process.env.MARKET_URL ?? 'http://localhost:3100';
const CLIENT = process.env.CLIENT_URL ?? 'http://localhost:3200';
const INSET = 34;

function token() {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({ exp: Math.floor(Date.now() / 1000) + 3600 })}.e2e`;
}

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const phone = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  locale: 'en-US',
  timezoneId: 'Asia/Seoul',
};

async function shimInset(page) {
  await page.addStyleTag({
    content: `:root{--safe-area-inset-bottom:${INSET}px;--tg-safe-area-inset-bottom:${INSET}px;--tg-content-safe-area-inset-bottom:0px}`,
  });
  await page.waitForFunction(
    (px) => getComputedStyle(document.querySelector('nav.tabbar')).paddingBottom === `${px}px`,
    INSET,
  );
}

async function shimStandalone(page) {
  await page.addStyleTag({
    content:
      ':root{--safe-area-inset-bottom:0px;--tg-safe-area-inset-bottom:0px;--tg-content-safe-area-inset-bottom:0px}',
  });
  await page.evaluate(() => document.documentElement.classList.add('ios-standalone'));
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('nav.tabbar')).paddingBottom === '20px',
  );
}

/** A band and the home-indicator pill, so the shots show what sits under the labels. */
async function paintIndicator(page, px) {
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate((bandPx) => {
    const band = document.createElement('div');
    Object.assign(band.style, {
      position: 'fixed',
      left: '0',
      right: '0',
      bottom: '0',
      height: `${bandPx}px`,
      background: 'rgba(180, 30, 30, 0.28)',
      pointerEvents: 'none',
      zIndex: '80',
    });
    const pill = document.createElement('div');
    Object.assign(pill.style, {
      position: 'absolute',
      left: '50%',
      bottom: '8px',
      width: '134px',
      height: '5px',
      marginLeft: '-67px',
      borderRadius: '3px',
      background: 'rgba(0, 0, 0, 0.85)',
    });
    band.append(pill);
    document.body.append(band);
  }, px);
}

async function mockMarket(page, orgType) {
  const org = {
    id: 'org-e2e',
    name: orgType === 'distributor' ? 'Haydar Wholesale' : 'Shohona Halal Mart',
    type: orgType,
    deletedAt: null,
  };
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('haydar.store.theme', 'modern');
      window.localStorage.setItem('haydar.store.org', 'org-e2e');
      window.localStorage.setItem('haydar-store:tg-prompt:user-e2e', String(Date.now()));
    } catch {
      // ignore
    }
  });
  await page.route('**/session/**', (route) => json(route, { accessToken: token() }));
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace(/^.*\/api\/v1/, '');
    if (p === '/me')
      return json(route, {
        id: 'user-e2e',
        name: 'Shokhzod Test',
        email: 'owner@example.test',
        hasPassword: true,
        locale: 'en',
        memberships: [
          { id: 'm1', role: 'admin', status: 'active', owner: true, organization: org },
        ],
        preferences: { lastOrganizationId: org.id, smartDefaults: true },
      });
    if (p === '/me/telegram/store')
      return json(route, { available: true, connected: true, username: 'shohona' });
    if (p === '/finance/summary')
      return json(route, { totals: { outstanding: 0, pendingPayments: 0 } });
    if (p === '/market/stock/status')
      return json(route, {
        cover: 14,
        lowDays: 7,
        salesDays: 14,
        money: false,
        summary: {
          products: 0,
          inStock: 0,
          units: 0,
          valueAtCost: 0,
          valueAtPrice: 0,
          uncostedUnits: 0,
          unpricedUnits: 0,
          out: 0,
          low: 0,
          notSelling: 0,
          toOrder: 0,
          expiring: 0,
          expired: 0,
          neverStocked: true,
        },
      });
    if (p === '/market/sales/report')
      return json(route, {
        period: 'today',
        from: '2026-12-15',
        to: '2026-12-15',
        total: 0,
        units: 0,
        profit: 0,
        unpricedUnits: 0,
        vat: 0,
        cost: 0,
        costedTotal: 0,
        uncostedUnits: 0,
        previous: { total: 0, units: 0, profit: 0, from: '2026-12-08', to: '2026-12-14' },
        days: [],
        products: [],
      });
    if (route.request().method() !== 'GET') return json(route, {});
    return json(route, { items: [], total: 0 });
  });
}

async function mockClient(page) {
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('haydar-client:install-hide', String(Date.now() + 86400000 * 30));
    } catch {
      // ignore
    }
  });
  await page.route('**/session/**', (route) => json(route, { accessToken: token() }));
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname.replace(/^.*\/api\/v1/, '');
    if (p === '/client/me')
      return json(route, {
        id: 'client-e2e',
        name: 'Shokhzod Test',
        email: 'shopper@example.test',
        locale: 'en',
        phone: '+821012345678',
        phoneVerified: true,
      });
    if (p === '/client/stores')
      return json(route, {
        stores: [
          {
            id: 's1',
            name: 'Shohona Halal Mart',
            address: 'Seoul',
            joinedAt: '2026-12-01T00:00:00.000Z',
            lastVisitAt: '2026-12-14T00:00:00.000Z',
            basketCount: 0,
            logoUrl: null,
          },
        ],
      });
    if (p === '/client/chats') return json(route, { items: [] });
    if (route.request().method() !== 'GET') return json(route, {});
    return json(route, { items: [], total: 0 });
  });
}

async function shot(page, name, mode) {
  if (mode === 'inset') await shimInset(page);
  else await shimStandalone(page);
  await paintIndicator(page, INSET);
  const file = path.join(outDir, `${name}-${mode}.png`);
  await page.screenshot({ path: file });
  console.log(file);
}

const browser = await chromium.launch();
await mkdir(outDir, { recursive: true });

for (const [who, orgType, pathName] of [
  ['store', 'contractor', '/app'],
  ['distributor', 'distributor', '/app'],
]) {
  for (const mode of ['inset', 'standalone']) {
    const context = await browser.newContext(phone);
    const page = await context.newPage();
    await mockMarket(page, orgType);
    await page.goto(`${MARKET}${pathName}`, { waitUntil: 'domcontentloaded' });
    await page.locator('nav.tabbar').waitFor({ state: 'visible' });
    await shot(page, who, mode);
    await context.close();
  }
}

for (const mode of ['inset', 'standalone']) {
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  await mockClient(page);
  await page.goto(`${CLIENT}/app/stores`, { waitUntil: 'domcontentloaded' });
  await page.locator('nav.tabbar').waitFor({ state: 'visible' });
  await shot(page, 'client', mode);
  await context.close();
}

await browser.close();
console.log(`wrote shots to ${outDir}`);
