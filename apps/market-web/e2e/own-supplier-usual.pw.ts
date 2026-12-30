import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 167): on a Manual supplier's Order page, starred items come
 * first and grey numbers show what the store usually orders.
 */
const SHOTS = resolve(process.cwd(), '../../docs/manual-supplier-usual');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const item = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  productId: `p-${id}`,
  name,
  supplierName: null,
  productCode: null,
  barcode: null,
  imageKey: null,
  imageUrl: null,
  thumbnailUrl: null,
  unit: 'box',
  unitsPerBox: 12,
  price: 24000,
  piecePrice: null,
  pricePerPiece: 2000,
  alsoByPiece: false,
  starred: false,
  archived: false,
  version: 1,
  ...over,
});

async function mock(page: Page) {
  const s = { stars: [] as string[], drafts: [] as unknown[], placed: null as unknown };
  const supplier = {
    id: 'own-1',
    name: 'Global Service',
    logoUrl: null,
    phone: null,
    note: null,
    archived: false,
    mergedInto: null,
    autoStockIn: false,
    public: false,
    itemCount: 3,
    version: 1,
    categories: [],
    items: [
      item('rice', 'Basmati rice'),
      item('oil', 'Sunflower oil', { alsoByPiece: true }),
      item('tea', 'Black tea', { unit: 'piece', unitsPerBox: 1, price: 3000 }),
    ],
  };
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    const at = '/market/custom-suppliers/own-1';
    if (path === at) return json(route, supplier);
    if (path === `${at}/usual`)
      return json(route, {
        date: '2026-12-30',
        basedOn: 4,
        sameWeekday: false,
        items: [
          { itemId: 'rice', unit: 'box', quantity: 3, times: 4 },
          { itemId: 'oil', unit: 'piece', quantity: 18, times: 3 },
        ],
      });
    if (path.endsWith('/star')) {
      s.stars.push(`${path.split('/').at(-2)}:${req.postData()}`);
      return json(route, {});
    }
    if (path === `${at}/orders` && req.method() === 'POST') {
      s.placed = req.postDataJSON();
      return json(
        route,
        {
          id: 'o-9',
          number: 9,
          pickupOn: '2026-12-30',
          note: null,
          status: 'placed',
          sharePath: '/o/x',
          version: 1,
          lines: [],
        },
        201,
      );
    }
    if (path === '/market/order-drafts') return json(route, { items: [] });
    if (path.startsWith('/market/order-drafts/')) {
      s.drafts.push(req.postDataJSON());
      return json(route, {});
    }
    return route.fallback();
  });
  return s;
}

for (const [theme, width, height] of [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[])
  test(`usual amounts and stars (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    const s = await mock(page);
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1/order');
    await expect(page.getByTestId('guess')).toHaveCount(2);
    // A guess is not an order.
    await expect(page.getByTestId('review-open')).toHaveCount(0);

    // Starred items move to the top and can be shown alone.
    await page.getByRole('button', { name: 'Star Sunflower oil', exact: true }).click();
    await expect(page.locator('.product-card').first()).toContainText('Sunflower oil');
    expect(s.stars).toEqual(['oil:{"starred":true}']);
    // Every button of a card stays inside it, on the narrowest phone too.
    for (const card of await page.locator('.product-card').all()) {
      const box = (await card.boundingBox())!;
      const last = (await card.locator('.stepper button').last().boundingBox())!;
      expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width);
      expect(last.width).toBeGreaterThanOrEqual(40);
    }
    await page.screenshot({ path: resolve(SHOTS, `order-${theme}-${width}.png`) });
    await page.getByRole('button', { name: 'Starred (1)' }).click();
    await expect(page.locator('.product-card')).toHaveCount(1);
    await page.getByRole('button', { name: 'All', exact: true }).click();

    // The guess comes in pieces, follows a switch to boxes, and ✓ makes it real.
    const oil = page.getByTestId('item-Sunflower oil');
    await expect(oil.getByLabel('Usual quantity of Sunflower oil')).toHaveAttribute(
      'placeholder',
      '18',
    );
    await oil.getByRole('button', { name: 'Box' }).click();
    await expect(oil.getByLabel('Usual quantity of Sunflower oil')).toHaveAttribute(
      'placeholder',
      '2',
    );
    await oil.getByRole('button', { name: 'Use the usual for Sunflower oil' }).click();
    await expect(oil.getByLabel('Boxes of Sunflower oil')).toHaveValue('2');

    // Typing over a guess keeps the cursor in the box.
    const rice = page.getByTestId('item-Basmati rice');
    await rice.getByLabel('Usual quantity of Basmati rice').focus();
    await page.keyboard.type('15');
    await expect(rice.getByLabel('Boxes of Basmati rice')).toHaveValue('15');
    await expect(page.getByTestId('usual-bar')).toHaveCount(0);

    // The pill waits until the keyboard is down.
    await rice.getByLabel('Boxes of Basmati rice').blur();
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review-line')).toHaveCount(2);
    await page.getByTestId('order-and-generate').click();
    await expect.poll(() => s.placed).not.toBeNull();
    expect((s.placed as { lines: unknown[] }).lines).toEqual([
      { itemId: 'oil', quantity: 2, unit: 'box' },
      { itemId: 'rice', quantity: 15, unit: 'box' },
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });

test('add all usual, or skip one; leaving without accepting saves nothing', async ({ page }) => {
  await mockStore(page);
  const s = await mock(page);
  await page.goto('/app/suppliers/own/own-1/order');
  await expect(page.getByTestId('guess')).toHaveCount(2);
  await page.locator('nav.tabbar').getByRole('link', { name: 'Stock' }).click();
  await page.waitForURL('**/app/inventory');
  expect(s.drafts).toEqual([]);
  await page.goto('/app/suppliers/own/own-1/order');
  await page.getByRole('button', { name: 'Skip Basmati rice' }).click();
  await expect(page.getByTestId('usual-all')).toHaveText('Add all usual (1)');
  await page.getByTestId('usual-all').click();
  await expect(page.getByLabel('Quantity of Sunflower oil')).toHaveValue('18');
  await expect(page.getByLabel('Boxes of Basmati rice')).toHaveValue('');
  await expect(page.getByTestId('review-open')).toBeVisible();
});
