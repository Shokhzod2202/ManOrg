import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-22 (owner: "Near expiry (4)" next to "0 Expiring"): the tab counts items, not
 * batches, and the Expiring tile counts expired items too, so both show the same number.
 */
const DIR = join(__dirname, '../../../docs/stock-reliability');

const lot = (id: string, product: string, name: string, quantity: number, daysLeft: number) => ({
  lotId: id,
  product: { id: product, name },
  location: { id: 'loc', name: 'Main' },
  quantity,
  expiresOn: '2026-12-25',
  lotCode: null,
  daysLeft,
  expired: daysLeft < 0,
});
// Three batches of two items: the labneh has an expired and a fresh batch.
const EXPIRING = {
  windowDays: 7,
  items: [
    lot('l1', 'p-labneh', 'Labneh 400g', 50, -3),
    lot('l2', 'p-labneh', 'Labneh 400g', 12, 4),
    lot('l3', 'p-feta', 'Feta 400g', 50, 5),
  ],
  nextCursor: null,
};
const item = (productId: string, name: string, onHand: number, expired: boolean) => ({
  productId,
  name,
  productCode: null,
  onHand,
  state: 'not_selling',
  soldLast: 0,
  perDay: 0,
  daysLeft: null,
  suggest: 0,
  caseQuantity: null,
  suggestBoxes: null,
  nearestExpiry: '2026-12-20',
  expired,
  expiringSoon: true,
  price: null,
  cost: null,
  valueAtPrice: null,
  valueAtCost: null,
});
const STATUS = {
  asOf: '2026-12-22',
  cover: 14,
  lowDays: 7,
  salesDays: 28,
  money: false,
  summary: {
    products: 2,
    inStock: 2,
    units: 112,
    valueAtCost: null,
    valueAtPrice: null,
    uncostedUnits: null,
    unpricedUnits: null,
    out: 0,
    low: 0,
    notSelling: 2,
    notStocked: 0,
    toOrder: 0,
    expiring: 2,
    expired: 1,
    neverStocked: false,
  },
  items: [item('p-labneh', 'Labneh 400g', 62, true), item('p-feta', 'Feta 400g', 50, false)],
};

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`Near expiry tab and Expiring tile agree (${theme})`, async ({ page }) => {
    await mockStore(page, { theme });
    const json = (body: unknown) => ({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
    await page.route('**/api/v1/market/stock**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/market/stock/expiring')) return route.fulfill(json(EXPIRING));
      if (path.endsWith('/market/stock/status')) return route.fulfill(json(STATUS));
      if (path.endsWith('/market/stock/settings'))
        return route.fulfill(
          json({ expiryAlertDays: [7, 3, 1], autoReceiveDeliveries: false, nearExpiryDays: null }),
        );
      if (path.endsWith('/market/stock/counts')) return route.fulfill(json({ items: [] }));
      if (path.endsWith('/market/stock')) {
        return route.fulfill(
          json({
            items: STATUS.items.map((i) => ({
              productId: i.productId,
              name: i.name,
              productCode: null,
              barcodes: [],
              onHand: i.onHand,
              needsCount: false,
              nearestExpiry: i.nearestExpiry,
              expired: i.expired,
              lots: [],
            })),
            nextCursor: null,
          }),
        );
      }
      return route.fallback();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/inventory');
    await expect(page.getByRole('tab', { name: /Near expiry/ })).toHaveText('Near expiry (2)');
    await expect(page.getByTestId('tile-expiring').locator('b')).toHaveText('2');
    mkdirSync(DIR, { recursive: true });
    await page.getByTestId('stock-overview').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `stock-${theme}.png`) });
  });
}
