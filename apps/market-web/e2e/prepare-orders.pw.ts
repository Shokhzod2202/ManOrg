import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/** Decided 2026-12-30: everything on To order as orders by supplier, to check before the truck. */
const SHOTS = resolve(process.cwd(), '../../docs/low-stock');
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];

const item = (productId: string, name: string, onHand: number, suggest: number) => ({
  productId,
  name,
  productCode: null,
  onHand,
  state: onHand ? 'low' : 'out',
  soldLast: 28,
  perDay: 1,
  daysLeft: onHand,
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
  item('p-olives', 'Lindsay olives 170 g', 2, 18),
  item('p-dates', 'Medjool dates 1 kg', 0, 14),
  item('p-bread', 'Round non', 2, 12),
  item('p-salt', 'Sea salt 500 g', 1, 6),
];
const STATUS = {
  asOf: '2026-12-30',
  cover: 14,
  lowDays: 7,
  salesDays: 28,
  money: false,
  summary: {
    products: 4,
    inStock: 3,
    units: 5,
    valueAtCost: null,
    valueAtPrice: null,
    uncostedUnits: null,
    unpricedUnits: null,
    out: 1,
    low: 3,
    notSelling: 0,
    notStocked: 0,
    toOrder: 4,
    expiring: 0,
    expired: 0,
    neverStocked: false,
  },
  items: ITEMS,
};
const line = (more: object) => ({ unit: null, step: 1, unitsPerBox: 1, why: 'only', ...more });
const SUGGESTED = {
  cover: 14,
  suppliers: [
    {
      supplier: { id: 'sup-olive', name: 'Olive House', manual: false },
      lines: [
        line({
          productId: 'o-olives',
          name: 'Olives 170 g',
          storeProductId: 'p-olives',
          storeName: 'Lindsay olives 170 g',
          onHand: 2,
          need: 18,
          quantity: 24,
          step: 12,
          unitsPerBox: 12,
          unitPrice: 3000,
          why: 'last',
        }),
        line({
          productId: 'o-dates',
          name: 'Dates 1 kg',
          storeProductId: 'p-dates',
          storeName: 'Medjool dates 1 kg',
          onHand: 0,
          need: 14,
          quantity: 14,
          unitPrice: 12000,
          why: 'cheapest',
        }),
      ],
    },
    {
      supplier: { id: 'sup-bakery', name: 'KB Bakery', manual: true },
      lines: [
        line({
          productId: 'b-bread',
          name: 'Round non',
          storeProductId: 'p-bread',
          storeName: 'Round non',
          onHand: 2,
          need: 12,
          quantity: 2,
          unit: 'box',
          unitsPerBox: 10,
          unitPrice: 20000,
        }),
      ],
    },
  ],
  noSupplier: [{ productId: 'p-salt', name: 'Sea salt 500 g', need: 6 }],
  onTheWay: 1,
};

async function mock(page: Page, theme: Theme, saved: { to: string; body: unknown }[]) {
  await mockStore(page, { theme });
  let failed = false;
  await page.route('**/api/v1/market/**', (route) => {
    const r = route.request();
    const path = new URL(r.url()).pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/market/stock/status') return json(route, STATUS);
    if (path === '/market/stock/expiring')
      return json(route, { windowDays: 7, items: [], nextCursor: null });
    if (path === '/market/stock/settings')
      return json(route, { expiryAlertDays: [7], autoReceiveDeliveries: false, nearExpiryDays: 7 });
    if (path === '/market/stock/counts') return json(route, { items: [] });
    if (path === '/market/stock') return json(route, { items: [], nextCursor: null });
    if (path === '/market/order-drafts/suggested') return json(route, SUGGESTED);
    if (path === '/market/order-drafts')
      return json(route, {
        items: [
          {
            id: 'draft-1',
            supplier: { id: 'sup-bakery', name: 'KB Bakery', manual: true },
            lines: [
              {
                productId: 'b-bread',
                quantity: 3,
                name: 'Round non',
                unitPrice: 2000,
                unit: 'piece',
              },
              { productId: 'b-cake', quantity: 1, name: 'Cake', unitPrice: 9000, unit: 'piece' },
            ],
            lineCount: 2,
            estimatedTotal: 15000,
            deliveryDate: null,
            updatedAt: '2026-12-30T01:00:00Z',
          },
        ],
      });
    if (path.startsWith('/market/order-drafts/') && r.method() === 'PUT') {
      // The second supplier fails once: trying again must not add the first one twice.
      if (path.endsWith('sup-bakery') && !failed) {
        failed = true;
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      }
      saved.push({ to: path.split('/').pop()!, body: r.postDataJSON() });
      return json(route, { draft: { id: 'draft-1' } });
    }
    return route.fallback();
  });
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`To order becomes orders by supplier (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const saved: { to: string; body: unknown }[] = [];
    await mock(page, theme, saved);
    // The running-out notice opens the list.
    await page.goto('/app/inventory?view=to_order');
    const list = page.getByTestId('to-order');
    await expect(list.getByTestId('stock-add-truck')).toHaveCount(4);
    await list.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: resolve(SHOTS, `list-${theme}-${width}.png`) });
    await page.getByTestId('prepare-orders').click();

    const sheet = page.getByTestId('review');
    await expect(sheet.getByTestId('prepare-supplier')).toHaveCount(2);
    const lines = sheet.getByTestId('prepare-line');
    await expect(lines).toHaveCount(3);
    // Boxes of 12 for a connected supplier, boxes for the Manual one, pieces otherwise.
    await expect(lines.nth(0).locator('input')).toHaveValue('2');
    await expect(lines.nth(0)).toContainText('ordered here last');
    await expect(lines.nth(0)).toContainText('36,000');
    await expect(lines.nth(1).locator('input')).toHaveValue('14');
    await expect(lines.nth(2).locator('input')).toHaveValue('2');
    await expect(sheet.getByTestId('prepare-none')).toContainText('Sea salt 500 g');
    await expect(sheet.getByTestId('review-foot')).toContainText('280,000');
    for (const box of await lines.locator('button').all()) {
      const b = (await box.boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width).toBeLessThanOrEqual(width);
    }
    const save = (await page.getByTestId('prepare-save').boundingBox())!;
    expect(save.y + save.height).toBeLessThanOrEqual(height);
    await page.screenshot({ path: resolve(SHOTS, `prepare-${theme}-${width}.png`) });

    await lines.nth(0).locator('input').fill('3');
    await lines.nth(1).locator('button').click();
    await expect(lines.nth(1).locator('input')).toHaveValue('0');
    expect(saved).toEqual([]);
    await page.getByTestId('prepare-save').click();
    await expect(sheet.locator('[role=alert], .error').first()).toBeVisible();
    await page.getByTestId('prepare-save').click();
    await expect(page.getByTestId('prepare-open')).toHaveCount(2);
    expect(saved).toEqual([
      {
        to: 'sup-olive',
        body: {
          lines: [{ productId: 'o-olives', name: 'Olives 170 g', unitPrice: 3000, quantity: 36 }],
        },
      },
      {
        // What waits there stays; two boxes of 10 go on top of 3 pieces, at the price of a piece.
        to: 'sup-bakery',
        body: {
          lines: [
            { productId: 'b-cake', quantity: 1, name: 'Cake', unitPrice: 9000, unit: 'piece' },
            {
              productId: 'b-bread',
              name: 'Round non',
              unitPrice: 2000,
              quantity: 23,
              unit: 'piece',
            },
          ],
        },
      },
    ]);
    await page.screenshot({ path: resolve(SHOTS, `done-${theme}-${width}.png`) });
    await expect(page.getByTestId('prepare-open').first()).toHaveAttribute(
      'href',
      /order\?supplier=sup-olive&review=1/,
    );
  });
}
