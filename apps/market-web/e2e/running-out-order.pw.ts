import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-23 (owner): on Stock → Running out, each item has Add to truck. It opens every
 * supplier that sells it, with the suggested amount filled in; it goes on that supplier's truck or
 * into a placed order that is still due.
 */
const DIR = join(__dirname, '../../../docs/running-out-order');
const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});
const status = (
  productId: string,
  name: string,
  onHand: number,
  state: string,
  suggest: number,
) => ({
  productId,
  name,
  productCode: null,
  onHand,
  state,
  soldLast: 48,
  perDay: 1.7,
  daysLeft: 1,
  suggest,
  caseQuantity: null,
  suggestBoxes: null,
  nearestExpiry: null,
  expired: false,
  expiringSoon: false,
  price: null,
  cost: null,
  valueAtPrice: null,
  valueAtCost: null,
});
const ITEMS = [
  status('p-olives', 'LindSay Olives', 2, 'low', 24),
  status('p-rice', 'Basmati rice 5 kg', 30, 'ok', 0),
];
const STATUS = {
  asOf: '2026-12-23',
  cover: 14,
  lowDays: 7,
  salesDays: 28,
  money: false,
  summary: {
    products: 2,
    inStock: 2,
    units: 32,
    valueAtCost: null,
    valueAtPrice: null,
    uncostedUnits: null,
    unpricedUnits: null,
    out: 0,
    low: 1,
    notSelling: 0,
    notStocked: 0,
    toOrder: 1,
    expiring: 0,
    expired: 0,
    neverStocked: false,
  },
  items: ITEMS,
};
const offer = (
  id: string,
  name: string,
  box: number | null,
  onTruck: number,
  openOrders: unknown[],
) => ({
  supplier: { id: `sup-${id}`, name, logoUrl: null },
  product: {
    id: `${id}-olives`,
    name: 'Lindsay ripe olives 170g',
    sellUnit: box ? 'box' : 'item',
    caseQuantity: box,
    available: true,
    imageUrl: null,
  },
  yourPrice: 2800,
  regularPrice: 2800,
  sale: null,
  onTruck,
  openOrders,
});
const OFFERS = [
  offer('food', 'Food Link', 12, 0, [
    {
      id: 'order-1',
      deliveryDate: '2026-12-24',
      version: 1,
      quantity: 12,
      lines: [
        { productId: 'food-olives', quantity: 12 },
        { productId: 'food-rice', quantity: 4 },
      ],
    },
  ]),
  offer('olive', 'Olive House', null, 4, []),
];

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`Running out: add an item to a supplier's order (${theme})`, async ({ page }) => {
    const writes: { path: string; body: unknown }[] = [];
    await mockStore(page, { theme });
    await page.route('**/api/v1/market/stock**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/market/stock/status')) return route.fulfill(json(STATUS));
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
            items: ITEMS.map((i) => ({
              productId: i.productId,
              name: i.name,
              productCode: null,
              barcodes: [],
              onHand: i.onHand,
              needsCount: false,
              nearestExpiry: null,
              expired: false,
              lots: [],
            })),
            nextCursor: null,
          }),
        );
      return route.fallback();
    });
    await page.route('**/api/v1/market/products/p-olives/offers', (route) =>
      route.fulfill(json({ items: OFFERS })),
    );
    await page.route('**/api/v1/market/order-drafts', (route) =>
      route.fulfill(
        json({
          items: [
            {
              id: 'draft-1',
              supplier: { id: 'sup-olive', name: 'Olive House' },
              lines: [{ productId: 'olive-olives', quantity: 4, name: 'Olives', unitPrice: 2800 }],
              lineCount: 1,
              estimatedTotal: 11200,
              deliveryDate: null,
              updatedAt: '2026-12-23T01:00:00Z',
            },
          ],
        }),
      ),
    );
    await page.route('**/api/v1/market/order-drafts/*', async (route) => {
      writes.push({ path: 'draft', body: route.request().postDataJSON() });
      await route.fulfill(json({ draft: { id: 'draft-1' } }));
    });
    await page.route('**/api/v1/orders/order-1/change-requests', async (route) => {
      writes.push({ path: 'change', body: route.request().postDataJSON() });
      await route.fulfill(
        json({ id: 'cr-1', items: [], status: 'pending', createdAt: '2026-12-23T01:00:00Z' }),
      );
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/inventory');
    // Only the Running out list has the button.
    await expect(page.getByTestId('stock-add-truck')).toHaveCount(0);
    await page.getByTestId('tile-low').click();
    await expect(page.getByTestId('stock-add-truck')).toHaveCount(1);
    mkdirSync(DIR, { recursive: true });
    await page.getByTestId('stock-add-truck').scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `list-${theme}.png`) });

    await page.getByTestId('stock-add-truck').click();
    const sheet = page.getByTestId('scan-order');
    const [food, olive] = [
      sheet.getByTestId('scan-offer').nth(0),
      sheet.getByTestId('scan-offer').nth(1),
    ];
    // 24 suggested: 2 boxes of 12 at Food Link, 24 items at Olive House.
    await expect(food.getByTestId('scan-offer-qty-input')).toHaveValue('2');
    await expect(olive.getByTestId('scan-offer-qty-input')).toHaveValue('24');
    await expect(food.getByTestId('scan-offer-suggested')).toBeVisible();
    await page.screenshot({ path: join(DIR, `sheet-${theme}.png`) });

    await food.getByTestId('scan-offer-order').click();
    await expect(food.getByTestId('scan-offer-done')).toBeVisible();
    await olive.getByTestId('scan-offer-truck').click();
    await expect(olive.getByTestId('scan-offer-done')).toContainText('Olive House');
    // The olives already on Olive House's truck go from 4 to 28.
    expect(writes).toEqual([
      {
        path: 'change',
        body: {
          lines: [
            { productId: 'food-olives', quantity: 36 },
            { productId: 'food-rice', quantity: 4 },
          ],
        },
      },
      {
        path: 'draft',
        body: {
          lines: [{ productId: 'olive-olives', quantity: 28, name: 'Olives', unitPrice: 2800 }],
        },
      },
    ]);
    await expect(page.locator('nav.tabbar')).toBeVisible();
  });
}
