import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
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
  { ...status('p-olives', 'LindSay Olives', 2, 'low', 24), caseQuantity: 12, suggestBoxes: 2 },
  status('p-bifa', 'Bifa finger biscuits', 1, 'low', 6),
  status('p-chicken', 'Chicken on Garnish', 7, 'low', 13),
  status('p-dinay', 'Dinay Banan Qulupnay yogurt drink 1 L', 3, 'low', 20),
  { ...status('p-drink', '1 No Brand Drink', 0, 'out', 24), daysLeft: 0 },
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
    out: 1,
    low: 4,
    notSelling: 0,
    notStocked: 0,
    toOrder: 5,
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

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#eef3e2"/><rect x="65" y="45" width="70" height="115" rx="12" fill="#5c7a2e"/><rect x="65" y="85" width="70" height="40" fill="#fff"/></svg>',
)}`;

async function mockInventory(
  page: Page,
  theme: Theme,
  writes: { path: string; body: unknown }[] = [],
) {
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
            needsCount: i.productId === 'p-chicken' || i.productId === 'p-dinay',
            nearestExpiry: i.productId === 'p-bifa' ? '2027-12-16' : null,
            expired: false,
            lots: [],
          })),
          nextCursor: null,
        }),
      );
    return route.fallback();
  });
  await page.route('**/api/v1/market/stock/movements**', (route) =>
    route.fulfill(json({ items: [], nextCursor: null })),
  );
  await page.route(/\/market\/products\/p-[a-z]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop();
    return route.fulfill(
      json({
        id,
        name: 'LindSay Olives',
        imageUrl: id === 'p-olives' ? PICTURE : null,
        moreImageUrls: [],
      }),
    );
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
}

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`Running out: add an item to a supplier's order (${theme})`, async ({ page }) => {
    const writes: { path: string; body: unknown }[] = [];
    await mockInventory(page, theme, writes);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/inventory');
    // Only the Running out list has the button.
    await expect(page.getByTestId('stock-add-truck')).toHaveCount(0);
    await page.getByTestId('tile-low').click();
    await expect(page.getByTestId('stock-add-truck')).toHaveCount(4);
    const row = page.getByTestId('stock-LindSay Olives');
    // Said once by the list itself, not again on every line.
    await expect(row).not.toContainText('Running out');
    await expect(page.getByTestId('stock-Chicken on Garnish')).toContainText('Needs count');
    mkdirSync(DIR, { recursive: true });
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: join(DIR, `list-${theme}.png`) });

    await page.getByTestId('stock-add-truck').first().click();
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
    await page.getByTestId('scan-order-close').click();
    // Ticked, so what is done shows at a glance; it can still be added again.
    await expect(page.getByTestId('stock-add-truck').first()).toHaveClass(/done/);
    await page.screenshot({ path: join(DIR, `list-added-${theme}.png`) });
    await expect(page.locator('nav.tabbar')).toBeVisible();
  });

  /** Decided 2026-12-26 (owner): To order has the truck button too, and no picture boxes. */
  test(`To order: add to truck, and the picture on a tap (${theme})`, async ({ page }) => {
    await mockInventory(page, theme);
    for (const [width, height] of theme === 'modern'
      ? [
          [360, 640],
          [390, 844],
        ]
      : [[390, 844]]) {
      await page.setViewportSize({ width: width!, height: height! });
      await page.goto('/app/inventory');
      await page.getByTestId('tile-to_order').click();
      const list = page.getByTestId('to-order');
      await expect(list.getByTestId('stock-add-truck')).toHaveCount(5);
      await expect(list.locator('img')).toHaveCount(0);
      await expect(list.getByTestId('order-LindSay Olives')).toContainText('2 boxes');
      // Every truck button is a full tap target inside the screen.
      for (const b of await list.getByTestId('stock-add-truck').all()) {
        const box = (await b.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(width!);
      }
      await list.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: join(DIR, `to-order-${theme}-${width}.png`) });
    }
    // One tap on the name shows the picture; an item without one shows none.
    await page.getByTestId('order-LindSay Olives').click();
    await expect(page.getByTestId('item-picture')).toBeVisible();
    await page.screenshot({ path: join(DIR, `to-order-open-${theme}.png`) });
    await page.getByTestId('order-Bifa finger biscuits').click();
    await expect(page.getByTestId('item-detail')).toBeVisible();
    await expect(page.getByTestId('item-picture')).toHaveCount(0);

    await page.getByTestId('stock-add-truck').first().click();
    const food = page.getByTestId('scan-offer').first();
    await expect(food.getByTestId('scan-offer-qty-input')).toHaveValue('2');
    await food.getByTestId('scan-offer-truck').click();
    await expect(food.getByTestId('scan-offer-done')).toBeVisible();
    await page.getByTestId('scan-order-close').click();
    await expect(page.getByTestId('stock-add-truck').first()).toHaveClass(/done/);
  });
}
