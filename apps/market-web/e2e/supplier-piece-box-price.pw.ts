import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 163): a Manual supplier's item shows its price per box and per
 * piece, and one sold both ways is ordered by either, switched on its card.
 */
const DIR = join(__dirname, '../../../docs/supplier-piece-box-price');
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

for (const [theme, width, height] of [
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
  ['modern', 360, 640],
] as const satisfies readonly (readonly [Theme, number, number])[]) {
  test(`price per box and per piece (${theme}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockStore(page, { theme });
    const item = (id: string, name: string, more: object = {}) => ({
      id,
      productId: `p-${id}`,
      name,
      supplierName: null,
      productCode: null,
      barcode: '4607171840015',
      imageKey: null,
      imageUrl: null,
      thumbnailUrl: null,
      unit: 'box',
      unitsPerBox: 12,
      price: 19200,
      piecePrice: null as number | null,
      pricePerPiece: 1600,
      alsoByPiece: false,
      archived: false,
      version: 1,
      ...more,
    });
    let pear = item('i1', 'Montella Pear 450 ml');
    const sent: { path: string; body: unknown }[] = [];
    await page.route('**/api/v1/market/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      const method = route.request().method();
      if (method !== 'GET') sent.push({ path, body: route.request().postDataJSON() });
      if (path === '/market/custom-suppliers/own-1/items/i1') {
        const body = route.request().postDataJSON() as Partial<typeof pear>;
        pear = { ...pear, ...body, version: pear.version + 1 };
        pear.pricePerPiece = pear.piecePrice ?? 1600;
        return json(route, pear);
      }
      if (path === '/market/custom-suppliers/own-1/orders')
        return json(
          route,
          method === 'POST'
            ? { id: 'mo-1', number: 1, status: 'placed', sharePath: null, lines: [] }
            : { items: [] },
        );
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
          itemCount: 3,
          version: 1,
          items: [
            pear,
            item('i2', 'Rye flour 0.95 kg'),
            item('i3', 'Honey 1 kg', { unit: 'piece', unitsPerBox: 1, price: 9000 }),
          ],
        });
      if (path === '/market/order-drafts') return json(route, { items: [] });
      return route.fallback();
    });
    mkdirSync(DIR, { recursive: true });

    // The item's form: sold both ways, with its own price per piece.
    await page.goto('/app/suppliers/own/own-1');
    await page.getByLabel('Sold by').first().selectOption('both');
    await expect(page.getByLabel('Sold by').first()).toHaveValue('both');
    const each = page.getByLabel('Price per piece (optional)').first();
    await expect(each).toHaveAttribute('placeholder', '1600');
    await each.fill('1700');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Box of 12 · ₩19,200 · ₩1,700 a piece')).toBeVisible();
    expect(sent.map((s) => s.body)).toEqual([
      { unit: 'box', alsoByPiece: true },
      { unitsPerBox: 12, piecePrice: 1700, price: 19200, supplierName: null },
    ]);
    await each.blur();
    await each.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `item-${theme}-${width}.png`) });

    await page.goto('/app/suppliers/own/own-1/order');
    const cards = page.locator('article.product-card');
    await expect(cards.nth(0)).toContainText('Price per box: ₩19,200');
    await expect(cards.nth(0)).toContainText('Price per piece: ₩1,700');
    await expect(cards.nth(1)).toContainText('Price per piece: ₩1,600');
    await expect(cards.nth(2)).toContainText('Price: ₩9,000');
    // Only an item sold both ways has the switch.
    await expect(page.getByRole('group', { name: /^Order .* by$/ })).toHaveCount(1);
    await page.getByRole('button', { name: 'More Montella Pear 450 ml' }).click();
    await cards.nth(0).getByRole('button', { name: 'Piece', exact: true }).click();
    // The same goods: one box is its 12 pieces.
    const n = page.getByLabel('Quantity of Montella Pear 450 ml');
    await expect(n).toHaveValue('12');
    await n.fill('5');
    await n.blur();
    await page.getByRole('button', { name: 'More Rye flour 0.95 kg' }).click();
    await page.screenshot({ path: join(DIR, `order-${theme}-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review-line').nth(0)).toContainText('5 × ₩1,700');
    await expect(page.getByTestId('review-line').nth(0)).toContainText('₩8,500');
    await page.getByTestId('order-and-generate').click();
    await expect(page.getByText('Order placed. Send this link to Global Service.')).toBeVisible();
    const placed = sent.find((s) => s.path.endsWith('/orders'))!.body as { lines: unknown };
    expect(placed.lines).toEqual([
      { itemId: 'i1', quantity: 5, unit: 'piece' },
      { itemId: 'i2', quantity: 1, unit: 'box' },
    ]);
  });
}
