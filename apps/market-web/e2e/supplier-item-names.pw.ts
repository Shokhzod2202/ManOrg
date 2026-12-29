import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 164): a Manual supplier's item can carry the supplier's own
 * name. The Order page, the review and the order use it, with the store's name in small beside it.
 */
const DIR = join(__dirname, '../../../docs/supplier-item-names');
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const THEIRS = 'Мука ржаная обдирная Увелка 0,95 кг';

for (const [theme, width, height] of [
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
  ['modern', 360, 640],
] as const satisfies readonly (readonly [Theme, number, number])[]) {
  test(`the supplier's own item names (${theme}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockStore(page, { theme });
    const item = (id: string, name: string, supplierName: string | null) => ({
      id,
      productId: `p-${id}`,
      name,
      supplierName,
      productCode: null,
      barcode: '4607171840015',
      imageKey: null,
      imageUrl: null,
      thumbnailUrl: null,
      unit: 'box',
      unitsPerBox: 12,
      price: 19200,
      piecePrice: null,
      pricePerPiece: 1600,
      alsoByPiece: false,
      archived: false,
      version: 1,
    });
    let rye = item('i1', 'Rye Flour (0.95)', null);
    const saved: unknown[] = [];
    await page.route('**/api/v1/market/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      if (path === '/market/custom-suppliers/own-1/items/i1') {
        const body = route.request().postDataJSON() as { supplierName: string | null };
        saved.push(body);
        rye = { ...rye, supplierName: body.supplierName, version: 2 };
        return json(route, rye);
      }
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
          itemCount: 2,
          version: 1,
          items: [rye, item('i2', 'Montella Pear 450 ml', null)],
        });
      if (path === '/market/custom-suppliers/own-1/orders') return json(route, { items: [] });
      if (path === '/market/order-drafts') return json(route, { items: [] });
      return route.fallback();
    });
    mkdirSync(DIR, { recursive: true });

    await page.goto('/app/suppliers/own/own-1');
    const field = page.getByLabel('Supplier’s name for it (optional)').first();
    await field.fill(THEIRS);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(THEIRS, { exact: true })).toBeVisible();
    await expect(page.getByText('Your name: Rye Flour (0.95)')).toBeVisible();
    expect(saved).toEqual([
      { unitsPerBox: 12, piecePrice: null, price: 19200, supplierName: THEIRS },
    ]);
    await field.blur();
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `item-${theme}-${width}.png`) });

    await page.goto('/app/suppliers/own/own-1/order');
    const cards = page.locator('article.product-card');
    await expect(cards.nth(0)).toContainText(THEIRS);
    await expect(cards.nth(0)).toContainText('Your name: Rye Flour (0.95)');
    // An item without the supplier's name looks as before.
    await expect(cards.nth(1)).not.toContainText('Your name');
    await page.screenshot({ path: join(DIR, `order-${theme}-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    // Both names find it.
    const search = page.getByLabel('Search your items by name or barcode');
    for (const q of ['увелка', 'rye flour']) {
      await search.fill(q);
      await expect(cards).toHaveCount(1);
    }
    await page.getByRole('button', { name: `More ${THEIRS}` }).click();
    await search.blur();
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review-line')).toContainText(THEIRS);
  });
}
