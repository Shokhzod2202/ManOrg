import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, seoulDay, type Theme } from './mock-api';

/** Owner, 2027-01-01: a short Stock page, and its numbers behind Stock Statistics. */
const SHOTS = resolve(process.cwd(), '../../docs/stock-statistics');
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const LOOKS = [
  ['modern', 360, 640, 'uz'],
  ['modern', 390, 844, 'en'],
  ['classic', 390, 844, 'ru'],
  ['warm', 390, 844, 'ko'],
  ['night', 390, 844, 'en'],
] as const satisfies readonly (readonly [Theme, number, number, 'en' | 'ko' | 'uz' | 'ru'])[];

const item = (name: string, onHand: number, perDay: number, cost: number | null, price: number) => {
  const daysLeft = perDay ? Math.floor(onHand / perDay) : null;
  return {
    productId: name,
    name,
    productCode: null,
    onHand,
    state: !onHand ? 'out' : !perDay ? 'not_selling' : daysLeft! < 7 ? 'low' : 'ok',
    soldLast: perDay * 28,
    perDay,
    daysLeft,
    suggest: daysLeft !== null && daysLeft < 7 ? perDay * 14 : 0,
    caseQuantity: null,
    suggestBoxes: null,
    nearestExpiry: null,
    expired: false,
    expiringSoon: false,
    price,
    cost,
    valueAtPrice: price * onHand,
    valueAtCost: cost === null ? null : cost * onHand,
  };
};
const ITEMS = [
  item('Basmati rice 5 kg', 240, 8, 11_000, 15_000),
  item('Medjool dates 1 kg', 0, 2, 9_000, 14_000),
  item('Lamb mince 500 g', 12, 4, 7_500, 9_900),
  item('Lindsay olives, green, pitted, 170 g', 96, 9, 2_100, 3_200),
  item('Sea salt 500 g', 60, 0, null, 1_500),
  ...Array.from({ length: 40 }, (_, i) => item(`Green tea no. ${i + 1}`, 50 + i, 1, 1_800, 2_900)),
];
const status = (money: boolean) => ({
  asOf: seoulDay(),
  cover: 14,
  lowDays: 7,
  salesDays: 28,
  money,
  summary: {
    products: ITEMS.length,
    inStock: ITEMS.filter((i) => i.onHand).length,
    units: 4123,
    valueAtCost: money ? 18_450_000 : null,
    valueAtPrice: money ? 26_730_000 : null,
    uncostedUnits: money ? 3387 : null,
    unpricedUnits: money ? 0 : null,
    out: 1,
    low: 1,
    notSelling: 1,
    notStocked: 0,
    stopped: 0,
    toOrder: 2,
    expiring: 0,
    expired: 0,
    neverStocked: false,
  },
  items: money ? ITEMS : ITEMS.map((i) => ({ ...i, cost: null, price: null, valueAtCost: null })),
});

function history(days: number, name: string | null) {
  let onHand = name ? 260 : 4300;
  const list = Array.from({ length: days }, (_, i) => {
    const received = i % 9 === 4 ? (name ? 60 : 700) : 0;
    const sold = name ? 8 : 70 + ((i * 37) % 40);
    onHand += received - sold;
    return { date: seoulDay(i - days + 1), received, sold, other: i % 11 === 5 ? -3 : 0, onHand };
  });
  return { asOf: seoulDay(), product: name ? { id: name, name } : null, days: list };
}

async function mock(page: Page, theme: Theme, locale: 'en' | 'ko' | 'uz' | 'ru', money = true) {
  await mockStore(page, { theme, locale });
  const asked: string[] = [];
  await page.route('**/api/v1/market/stock**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/market/stock/status') return json(route, status(money));
    if (path === '/market/stock/history') {
      asked.push(url.search);
      return json(
        route,
        history(Number(url.searchParams.get('days')), url.searchParams.get('productId')),
      );
    }
    if (path === '/market/stock/settings')
      return json(route, { expiryAlertDays: [7], autoReceiveDeliveries: false, nearExpiryDays: 7 });
    if (path === '/market/stock/counts') return json(route, { items: [] });
    if (path === '/market/stock/expiring')
      return json(route, { windowDays: 7, items: [], nextCursor: null });
    if (path === '/market/stock') return json(route, { items: [], nextCursor: null });
    return route.fallback();
  });
  return asked;
}

const fits = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height, locale] of LOOKS) {
  test(`Stock is short, its numbers behind a button (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const asked = await mock(page, theme, locale);
    await page.goto('/app/inventory');
    const card = page.getByTestId('stock-overview');
    await expect(card.getByTestId('stock-worth')).toContainText('18,450,000');
    await expect(card).not.toContainText('26,730,000');
    await expect(card).not.toContainText('3,387');
    await expect(page.getByTestId('ai-stock')).toHaveCount(0);
    const open = page.getByTestId('stock-statistics');
    const b = (await open.boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.x + b.width).toBeLessThanOrEqual(width);
    await fits(page, width);
    await page.screenshot({ path: resolve(SHOTS, `stock-${theme}-${width}.png`) });
    await open.click();

    await expect(page.getByTestId('stat-worth')).toContainText('26,730,000');
    await expect(page.getByTestId('stat-worth')).toContainText('3,387');
    await expect(page.getByTestId('stat-levels')).toContainText('4,123');
    await expect(page.getByTestId('stat-chart')).toBeVisible();
    await fits(page, width);
    await page.screenshot({ path: resolve(SHOTS, `statistics-${theme}-${width}.png`) });

    // The day under the finger is read out.
    const chart = (await page.getByTestId('stat-chart').boundingBox())!;
    const before = await page.getByTestId('stat-day').innerText();
    await page.mouse.move(chart.x + 4, chart.y + 40);
    await expect(page.getByTestId('stat-day')).not.toHaveText(before);
    await page.getByTestId('stat-days-90').click();
    await expect.poll(() => asked.at(-1)).toBe('?days=90');

    await page.getByTestId('stat-soon-14').click();
    const rows = page.getByTestId('stat-products').locator('.stat-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Lamb mince');
    await page.getByTestId('stat-products').scrollIntoViewIfNeeded();
    await page.getByTestId('stat-products').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: resolve(SHOTS, `products-${theme}-${width}.png`) });
    await rows.first().click();
    await expect.poll(() => asked.at(-1)).toContain('productId=Lamb');
    await expect(page.getByTestId('stat-history-of')).toHaveText('Lamb mince 500 g');
    await page.getByTestId('stat-all').click();
    await expect(page.getByTestId('stat-all')).toHaveCount(0);

    await page.getByTestId('stat-soon-14').click();
    await page.getByTestId('stat-order-worth').click();
    await expect(rows.first()).toContainText('Basmati rice');
    await page.getByTestId('stat-search').fill('olive');
    await expect(rows).toHaveCount(1);
  });
}

test('someone who may not see money sees units only', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await mock(page, 'modern', 'en', false);
  await page.goto('/app/inventory');
  await expect(page.getByTestId('stock-overview')).toContainText('44 items in stock');
  await page.getByTestId('stock-statistics').click();
  await expect(page.getByTestId('stat-levels')).toBeVisible();
  await expect(page.getByTestId('stat-worth')).toHaveCount(0);
  await expect(page.getByTestId('stat-order-worth')).toHaveCount(0);
  await expect(page.locator('.main-col')).not.toContainText('₩');
});
