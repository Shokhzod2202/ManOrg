import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner): every line of the stock lists has a button to stop selling the item,
 * which takes it out of the lists; Sell again brings it back.
 */
const DIR = join(__dirname, '../../../docs/stop-selling');
const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});
const PRODUCTS = [
  { id: 'p-drink', name: '1 No Brand Drink', onHand: 0, state: 'out', suggest: 21, perDay: 3 },
  { id: 'p-mi', name: 'ABC Mi Coreng Chicken', onHand: 0, state: 'out', suggest: 3, perDay: 0.3 },
  { id: 'p-ayran', name: 'AYRAN SPICY', onHand: 0, state: 'out', suggest: 4, perDay: 0.5 },
  { id: 'p-tea', name: 'Ahmad Tea Peach Passion', onHand: 2, state: 'low', suggest: 24, perDay: 2 },
  { id: 'p-rice', name: 'Basmati rice 5 kg', onHand: 30, state: 'ok', suggest: 0, perDay: 1 },
];

for (const [theme, width, height] of [
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
  ['modern', 360, 640],
] as const satisfies readonly (readonly [Theme, number, number])[]) {
  test(`stop selling an item and sell it again (${theme}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockStore(page, { theme });
    const stopped = new Set<string>();
    const sent: { path: string; body: unknown }[] = [];
    let fail = false;
    await page.route('**/api/v1/market/stock**', (route) => {
      const path = new URL(route.request().url()).pathname;
      const items = PRODUCTS.map((p) => ({
        productId: p.id,
        name: p.name,
        productCode: null,
        onHand: p.onHand,
        state: stopped.has(p.id) ? 'stopped' : p.state,
        soldLast: 10,
        perDay: p.perDay,
        daysLeft: p.onHand ? 1 : 0,
        suggest: stopped.has(p.id) ? 0 : p.suggest,
        caseQuantity: p.id === 'p-tea' ? 12 : null,
        suggestBoxes: p.id === 'p-tea' && !stopped.has(p.id) ? 2 : null,
        expired: false,
        expiringSoon: false,
      }));
      const n = (state: string) => items.filter((i) => i.state === state).length;
      if (path.endsWith('/market/stock/status'))
        return route.fulfill(
          json({
            cover: 7,
            lowDays: 7,
            salesDays: 28,
            money: false,
            summary: {
              products: items.length,
              inStock: 2,
              units: 32,
              valueAtCost: null,
              valueAtPrice: null,
              uncostedUnits: null,
              unpricedUnits: null,
              out: n('out'),
              low: n('low'),
              notSelling: 0,
              toOrder: items.filter((i) => i.suggest > 0).length,
              expiring: 0,
              expired: 0,
              neverStocked: false,
            },
            items,
          }),
        );
      if (path.endsWith('/market/stock/expiring'))
        return route.fulfill(json({ windowDays: 7, items: [], nextCursor: null }));
      if (path.endsWith('/market/stock/settings'))
        return route.fulfill(
          json({ expiryAlertDays: [7, 3, 1], autoReceiveDeliveries: false, nearExpiryDays: null }),
        );
      if (path.endsWith('/market/stock/counts')) return route.fulfill(json({ items: [] }));
      if (path.endsWith('/market/stock'))
        return route.fulfill(
          json({
            items: PRODUCTS.map((p) => ({
              productId: p.id,
              name: p.name,
              productCode: null,
              barcodes: [],
              onHand: p.onHand,
              sellingStopped: stopped.has(p.id),
              needsCount: p.id === 'p-mi',
              nearestExpiry: null,
              expired: false,
              lots: [],
            })),
            nextCursor: null,
          }),
        );
      return route.fallback();
    });
    await page.route('**/api/v1/market/products/*/selling', (route) => {
      const path = new URL(route.request().url()).pathname;
      const id = path.split('/').at(-2)!;
      const body = route.request().postDataJSON() as { selling: boolean };
      sent.push({ path: path.replace(/^.*\/api\/v1/, ''), body });
      if (fail)
        return route.fulfill({
          ...json({ error: { code: 'FORBIDDEN', message: 'Not allowed.' } }),
          status: 403,
        });
      if (body.selling) stopped.delete(id);
      else stopped.add(id);
      return route.fulfill(json({ productId: id, selling: body.selling }));
    });
    mkdirSync(DIR, { recursive: true });

    await page.goto('/app/inventory');
    await expect(page.getByTestId('filter-stopped')).toHaveCount(0);
    await page.getByTestId('tile-to_order').click();
    const list = page.getByTestId('to-order');
    await expect(list.getByTestId('stop-selling')).toHaveCount(4);
    await expect(list.getByTestId('stock-add-truck')).toHaveCount(4);
    const button = await list.getByTestId('stop-selling').first().boundingBox();
    expect(button!.width).toBeGreaterThanOrEqual(44);
    expect(button!.height).toBeGreaterThanOrEqual(44);
    await list.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `to-order-${theme}-${width}.png`) });

    // Tapped: the line stays, says so, and can be turned back on; the tiles count one less.
    await page.getByRole('button', { name: 'Stop selling ABC Mi Coreng Chicken' }).click();
    await page.getByRole('button', { name: 'Stop selling AYRAN SPICY' }).click();
    await expect(list.getByTestId('order-AYRAN SPICY')).toContainText('Stopped selling');
    await expect(page.getByTestId('tile-to_order')).toContainText('2');
    await expect(page.getByTestId('filter-stopped')).toContainText('2');
    await expect(page.getByTestId('filter-needs-count')).toContainText('0');
    await page.screenshot({ path: join(DIR, `stopped-${theme}-${width}.png`) });
    await page.getByRole('button', { name: 'Sell AYRAN SPICY again' }).click();
    await expect(page.getByRole('button', { name: 'Stop selling AYRAN SPICY' })).toBeVisible();
    await expect(page.getByTestId('tile-to_order')).toContainText('3');
    expect(sent).toEqual([
      { path: '/market/products/p-mi/selling', body: { selling: false } },
      { path: '/market/products/p-ayran/selling', body: { selling: false } },
      { path: '/market/products/p-ayran/selling', body: { selling: true } },
    ]);

    // Gone from the other lists, found by a search, and kept in its own list.
    await page.getByTestId('tile-out').click();
    await expect(page.getByTestId('stock-AYRAN SPICY')).toBeVisible();
    await expect(page.getByTestId('stock-ABC Mi Coreng Chicken')).toHaveCount(0);
    await page.getByTestId('tile-out').click();
    await expect(page.getByTestId('stock-Basmati rice 5 kg')).toBeVisible();
    await expect(page.getByTestId('stock-ABC Mi Coreng Chicken')).toHaveCount(0);
    await page.getByTestId('stock-search').fill('coreng');
    await expect(page.getByTestId('stock-ABC Mi Coreng Chicken')).toContainText('Stopped selling');
    await page.getByTestId('stock-search').fill('');
    await page.getByTestId('filter-stopped').click();
    await expect(page.getByTestId('sell-again')).toHaveCount(1);
    await expect(page.getByText('These are out of your stock lists.')).toBeVisible();
    await page.screenshot({ path: join(DIR, `list-${theme}-${width}.png`) });

    // Refused: it goes back to how it was, and says why.
    fail = true;
    await page.getByRole('button', { name: 'Sell ABC Mi Coreng Chicken again' }).click();
    await expect(page.getByText('Not allowed.')).toBeVisible();
    await expect(page.getByTestId('sell-again')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}
