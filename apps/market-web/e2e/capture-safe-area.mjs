/**
 * iPhone-sized shots of the store, distributor and client tab bars with a simulated 34px
 * home-indicator inset. Chromium cannot set env(safe-area-inset-*), so the inset is supplied
 * as the same CSS variables the bars read (--safe-area-inset-bottom and the Telegram vars).
 *
 *   node e2e/capture-safe-area.mjs before|after
 *
 * Market app on :3100, client app on :3200 (next dev).
 */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const phase = process.argv[2] === 'before' ? 'before' : 'after';
const outDir = path.resolve(import.meta.dirname, '../../../docs/tab-bar-safe-area');
const MARKET = process.env.MARKET_URL ?? 'http://localhost:3100';
const CLIENT = process.env.CLIENT_URL ?? 'http://localhost:3200';
const INSET = 34;

function token() {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({ exp: Math.floor(Date.now() / 1000) + 3600 })}.e2e`;
}

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * Chromium cannot set env(). React hydration also drops a style attribute set before
 * paint, so the inset is a stylesheet added once the app is on screen. Both the test
 * shim and Telegram's device inset are 34px; a sum of them would be 68.
 */
async function shimSafeArea(page) {
  await page.addStyleTag({
    content: `:root{--safe-area-inset-bottom:${INSET}px;--tg-safe-area-inset-bottom:${INSET}px;--tg-content-safe-area-inset-bottom:0px}`,
  });
  await page.waitForFunction(
    (px) => getComputedStyle(document.querySelector('nav.tabbar')).paddingBottom === `${px}px`,
    INSET,
  );
}

/** A 34px band and the home-indicator pill, so the shots show what sits under it. */
async function paintIndicator(page) {
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.evaluate((px) => {
    const band = document.createElement('div');
    band.dataset.testid = 'safe-area-shim';
    Object.assign(band.style, {
      position: 'fixed',
      left: '0',
      right: '0',
      bottom: '0',
      height: `${px}px`,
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
  }, INSET);
}

async function shot(page, name) {
  await paintIndicator(page);
  await page.screenshot({ path: path.join(outDir, `${name}-${phase}.png`) });
}

async function mockMarket(page, orgType) {
  const org = {
    id: 'org-e2e',
    name: orgType === 'distributor' ? 'Haydar Wholesale' : 'Shohona Halal Mart',
    type: orgType,
    deletedAt: null,
  };
  await page.addInitScript(
    ([theme]) => {
      try {
        window.localStorage.setItem('haydar.store.theme', theme);
        window.localStorage.setItem('haydar.store.org', 'org-e2e');
        window.localStorage.setItem('haydar-store:tg-prompt:user-e2e', String(Date.now()));
      } catch {
        // ignore
      }
    },
    [process.env.THEME ?? ''],
  );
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

async function openMarket(browser, orgType, theme, pathName) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    locale: 'en-US',
    timezoneId: 'Asia/Seoul',
  });
  const page = await context.newPage();
  process.env.THEME = theme;
  await mockMarket(page, orgType);
  await page.goto(`${MARKET}${pathName}`, { waitUntil: 'domcontentloaded' });
  await page.locator('nav.tabbar').waitFor({ state: 'visible' });
  if (phase === 'after') await shimSafeArea(page);
  return { context, page };
}

const browser = await chromium.launch();
await mkdir(outDir, { recursive: true });

const shots = [
  ['store', 'contractor', 'modern', '/app'],
  ['store', 'contractor', 'night', '/app'],
  ['distributor', 'distributor', 'modern', '/app'],
  ['distributor', 'distributor', 'classic', '/app'],
];

for (const [who, orgType, theme, pathName] of shots) {
  if (phase === 'before' && theme !== 'modern') continue;
  const { context, page } = await openMarket(browser, orgType, theme, pathName);
  await shot(page, `${who}-${theme}`);
  await context.close();
}

{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    locale: 'en-US',
    timezoneId: 'Asia/Seoul',
  });
  const page = await context.newPage();
  await mockClient(page);
  await page.goto(`${CLIENT}/app/stores`, { waitUntil: 'domcontentloaded' });
  await page.locator('nav.tabbar').waitFor({ state: 'visible' });
  if (phase === 'after') await shimSafeArea(page);
  await shot(page, 'client-modern');
  await context.close();
}

await browser.close();
console.log(`wrote ${phase} shots to ${outDir}`);
