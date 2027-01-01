import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, seoulDay, type Theme } from './mock-api';

/**
 * Decided 2027-01-01 (owner): a store compares its own suppliers' prices for the same product,
 * while ordering and on Suppliers → Compare prices.
 */
const SHOTS = resolve(process.cwd(), '../../docs/compare-prices');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const supplier = (id: string, name: string) => ({
  linkId: `link-${id}`,
  status: 'approved',
  organization: { id, name, type: 'distributor', typeLabel: 'Distributor' },
  tier: null,
  terms: { deliveryWeekdays: [1, 2, 3, 4, 5], cutoffDaysBefore: 1, cutoffTime: '18:00' },
  nextDeliveryDays: [
    { date: seoulDay(1), orderBy: { date: seoulDay(0), time: '18:00' }, open: true },
  ],
  autoStockIn: false,
});
const item = (id: string, name: string, yourPrice: number, caseQuantity: number | null = null) => ({
  id,
  name,
  productCode: null,
  packQuantity: null,
  packUnit: null,
  caseQuantity,
  sellUnit: 'item',
  halalStatus: 'halal',
  available: true,
  anchorPrice: yourPrice,
  regularPrice: yourPrice,
  yourPrice,
  imageUrl: null,
  starred: false,
});
const offer = (s: [string, string, boolean], itemId: string, name: string, piece: number) => ({
  supplier: { id: s[0], name: s[1], manual: s[2] },
  itemId,
  name,
  unit: s[2] ? 'box' : null,
  unitsPerBox: s[2] ? 10 : 1,
  unitPrice: s[2] ? piece * 10 : piece,
  pricePerPiece: piece,
  lastOrderedAt: null as string | null,
});
const A = ['sup-1', 'Haydar Wholesale', false] as [string, string, boolean];
const B = ['sup-2', 'Example Foods', false] as [string, string, boolean];
const M = ['own-1', 'Ansan Market', true] as [string, string, boolean];
const COMPARED = [
  {
    productId: 'p-1',
    name: 'Medjool dates, large, 1 kg box',
    payMore: 1300,
    offers: [
      offer(M, 'm-1', 'Dates 1 kg', 11600),
      offer(B, 'b-1', 'Medjool 1 kg', 12400),
      { ...offer(A, 'a-1', 'Medjool dates 1 kg', 12900), lastOrderedAt: '2026-12-20T03:00:00Z' },
    ],
  },
  {
    productId: null,
    name: 'Sunflower oil 1.8 L',
    payMore: 0,
    offers: [
      offer(A, 'a-2', 'Sunflower oil 1.8 L', 7900),
      offer(B, 'b-2', 'Sunflower oil 1.8 L', 8300),
    ],
  },
];

async function mock(page: Page, fails = false) {
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/market/suppliers')
      return json(route, { items: [supplier(A[0], A[1]), supplier(B[0], B[1])] });
    if (path === '/market/price-comparison')
      return fails
        ? json(route, { error: { code: 'INTERNAL', message: 'No.' } }, 500)
        : json(route, { total: 2, items: COMPARED });
    if (path === '/market/suppliers/sup-1/catalog')
      return json(route, {
        items: [
          item('a-1', 'Medjool dates 1 kg', 12900, 6),
          item('a-2', 'Sunflower oil 1.8 L', 7900),
          item('a-3', 'Black tea 100 bags', 9900),
        ],
        promotions: [],
      });
    if (path === '/market/suppliers/sup-2/catalog')
      return json(route, { items: [item('b-1', 'Medjool 1 kg', 12400)], promotions: [] });
    if (path === '/market/custom-suppliers')
      return json(route, {
        items: [
          {
            id: 'own-1',
            name: M[1],
            logoUrl: null,
            phone: null,
            archived: false,
            mergedInto: null,
            autoStockIn: false,
            itemCount: 2,
            version: 1,
          },
        ],
      });
    if (path === '/market/custom-suppliers/own-1')
      return json(route, {
        id: 'own-1',
        name: M[1],
        archived: false,
        categories: [],
        items: [
          ['m-1', 'Dates 1 kg'],
          ['m-2', 'Rice 10 kg'],
        ].map(([id, name]) => ({
          id,
          name,
          barcode: null,
          imageUrl: null,
          unit: 'box',
          unitsPerBox: 10,
          price: 116000,
          pricePerPiece: 11600,
          archived: false,
        })),
      });
    return route.fallback();
  });
}

const RUNS: [number, number, Theme][] = [
  [360, 640, 'modern'],
  [390, 844, 'modern'],
  [390, 844, 'classic'],
  [390, 844, 'warm'],
  [390, 844, 'night'],
];
for (const [w, h, theme] of RUNS)
  test(`a cheaper supplier is one tap away while ordering, ${w}x${h} ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: w, height: h });
    await mockStore(page, { theme });
    await mock(page);
    mkdirSync(SHOTS, { recursive: true });
    const shot = (n: string) => page.screenshot({ path: `${SHOTS}/${n}-${theme}-${w}.png` });
    await page.goto('/app/order?supplier=sup-1');
    const note = page.getByTestId('cheaper-note');
    await expect(note).toHaveText('Cheaper at Ansan Market: ₩11,600');
    await expect(note).toHaveCount(1);
    await shot('order');
    await note.click();
    const sheet = page.getByTestId('cheaper-sheet');
    await expect(sheet.getByTestId('price-offer')).toHaveCount(3);
    await expect(sheet.getByTestId('price-offer').first()).toContainText('₩116,000 a box');
    await shot('sheet');
    await sheet.getByTestId('price-offer').first().click();
    await expect(page).toHaveURL(/\/app\/suppliers\/own\/own-1\/order\?q=Dates/);
    await expect(page.getByTestId('item-Dates 1 kg')).toBeVisible();
    await expect(page.getByTestId('item-Rice 10 kg')).toHaveCount(0);
    await expect(page.getByTestId('cheaper-note')).toHaveCount(0);

    await page.goto('/app/distributors');
    await page.getByTestId('compare').click();
    await expect(page.getByTestId('compared')).toHaveCount(2);
    await expect(page.getByTestId('pay-more')).toHaveCount(1);
    await shot('compare');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    await page.getByLabel('Product or supplier').fill('oil');
    await expect(page.getByTestId('compared')).toHaveCount(1);
  });

test('ordering works when the comparison fails', async ({ page }) => {
  await mockStore(page);
  await mock(page, true);
  await page.goto('/app/order?supplier=sup-1');
  await page.getByRole('button', { name: 'More Black tea 100 bags' }).click();
  await expect(page.locator('.order-pill-count')).toHaveText('1');
  await expect(page.getByTestId('cheaper-note')).toHaveCount(0);
});
