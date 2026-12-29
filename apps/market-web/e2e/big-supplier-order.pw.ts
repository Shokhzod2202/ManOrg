import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (issue 165): a Manual supplier with 556 items (373 on the list, 183 archived)
 * opens its Order page at once on a phone. The lists are drawn in parts with small photos; before,
 * every row and every full-size photo was drawn at once and the page froze.
 */
const DIR = join(__dirname, '../../../docs/big-supplier-order');
const N = 556;
const ACTIVE = 373;
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const PHOTO = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 100"><rect width="80" height="100" fill="#e8eef0"/><rect x="26" y="18" width="28" height="66" rx="8" fill="#3f7f6b"/></svg>',
);

const items = (count: number, active: number) =>
  Array.from({ length: count }, (_, k) => ({
    id: `i${k + 1}`,
    productId: `p${k + 1}`,
    name: `Montella ${k + 1}`,
    productCode: null,
    barcode: String(4600000000000 + k + 1),
    imageKey: null,
    imageUrl: `http://img.e2e/full/${k + 1}.jpg`,
    thumbnailUrl: `http://img.e2e/thumb/${k + 1}.webp`,
    unit: 'box',
    unitsPerBox: 12,
    price: 19200,
    piecePrice: null,
    pricePerPiece: 1600,
    alsoByPiece: false,
    archived: k >= active,
    version: 1,
  }));

async function supplier(page: Page, theme: Theme, count: number, active: number) {
  await mockStore(page, { theme });
  const asked: string[] = [];
  await page.route('http://img.e2e/**', (route) => {
    asked.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PHOTO });
  });
  await page.route('**/api/v1/market/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/market/custom-suppliers/own-1')
      return json(route, {
        id: 'own-1',
        name: 'Global Service',
        logoUrl: null,
        phone: null,
        note: null,
        archived: false,
        mergedInto: null,
        autoStockIn: false,
        public: false,
        itemCount: active,
        version: 1,
        items: items(count, active),
      });
    if (path === '/market/custom-suppliers/own-1/orders') return json(route, { items: [] });
    if (path === '/market/order-drafts') return json(route, { items: [] });
    return route.fallback();
  });
  return asked;
}

const rows = (page: Page) => page.getByRole('button', { name: 'Remove', exact: true });
const cards = (page: Page) => page.locator('article.product-card');

for (const [theme, width, height] of [
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
  ['modern', 360, 640],
] as const satisfies readonly (readonly [Theme, number, number])[]) {
  test(`Order opens at once for a supplier with 556 items (${theme}, ${width})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const asked = await supplier(page, theme, N, ACTIVE);
    mkdirSync(DIR, { recursive: true });
    await page.goto('/app/suppliers/own/own-1');
    await expect(rows(page)).toHaveCount(30);
    // Only photos near the screen, and only small copies.
    expect(asked.filter((u) => u.includes('/full/'))).toEqual([]);
    expect(asked.length).toBeLessThanOrEqual(30);
    const list = page.getByRole('searchbox', { name: 'Search this list' });
    await list.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `list-${theme}-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );

    await page.getByRole('link', { name: 'Order', exact: true }).click();
    await expect(cards(page)).toHaveCount(40, { timeout: 2000 });
    await page.screenshot({ path: join(DIR, `order-${theme}-${width}.png`) });
    // An item far down the list is found by name, ordered, and stays when the search is cleared.
    const search = page.getByLabel('Search your items by name or barcode');
    await search.fill('Montella 370');
    await expect(cards(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'More Montella 370' }).click();
    await search.fill('');
    // The Review pill hides while typing (decided 2026-12-08), so leave the field.
    await search.blur();
    await expect(cards(page)).toHaveCount(40);
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review-line')).toContainText('Montella 370');
    expect(asked.filter((u) => u.includes('/full/'))).toEqual([]);
  });
}

test('the rest of a long list comes while scrolling, and archived items on request', async ({
  page,
}) => {
  await supplier(page, 'modern', N, ACTIVE);
  await page.goto('/app/suppliers/own/own-1');
  await expect(rows(page)).toHaveCount(30);
  await page.getByTestId('show-more').scrollIntoViewIfNeeded();
  await expect.poll(() => rows(page).count()).toBeGreaterThan(30);
  await page.getByRole('searchbox', { name: 'Search this list' }).fill('Montella 556');
  await expect(page.getByText('No items match.')).toBeVisible();
  await page.getByRole('button', { name: 'Show archived (183)' }).click();
  await expect(page.getByText('Montella 556', { exact: true })).toBeVisible();

  await page.goto('/app/suppliers/own/own-1/order');
  await expect(cards(page)).toHaveCount(40);
  for (let n = 80; n <= ACTIVE; n += 40) {
    await cards(page).last().scrollIntoViewIfNeeded();
    await expect.poll(() => cards(page).count()).toBeGreaterThanOrEqual(n);
  }
  await cards(page).last().scrollIntoViewIfNeeded();
  await expect(cards(page)).toHaveCount(ACTIVE);
  await expect(page.getByTestId('show-more')).toHaveCount(0);
});

test('a short list looks as it always did', async ({ page }) => {
  await supplier(page, 'modern', 6, 5);
  await page.goto('/app/suppliers/own/own-1');
  await expect(rows(page)).toHaveCount(5);
  await expect(page.getByText('Montella 6', { exact: true })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Search this list' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Show archived/ })).toHaveCount(0);
  await expect(page.getByTestId('show-more')).toHaveCount(0);
});
