import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { THEMES } from './mock-api';

/**
 * Decided 2026-12-18 (owner): the supplier who opens a store's order link can copy the order as
 * text and download it as a spreadsheet file, with two buttons under the order's header.
 */
const DOCS = join(process.cwd(), '..', '..', 'docs', 'order-link-export');
mkdirSync(DOCS, { recursive: true });

const ORDER = {
  store: { name: 'SHOHONA HALAL MART', phone: '010-1234-5678', address: 'Ansan, Wongok-dong' },
  supplierName: 'Halal Baraka (Kalbasa)',
  number: 1,
  pickupOn: '2026-12-19',
  note: null,
  status: 'placed',
  supplierNote: null,
  supplierUpdatedAt: null,
  total: 0,
  unpricedLines: 2,
  version: 1,
  lines: [
    {
      id: 'l1',
      name: 'Beef kalbasa 500g',
      barcode: '8801234567890',
      imageUrl: null,
      unit: 'box',
      unitsPerBox: 12,
      quantity: 2,
      price: null,
      supplierQuantity: null,
      outOfStock: false,
      supplierPrice: null,
      finalQuantity: 2,
      unitPrice: null,
      amount: null,
    },
    {
      id: 'l2',
      name: 'Chicken sausage',
      barcode: null,
      imageUrl: null,
      unit: 'piece',
      unitsPerBox: 1,
      quantity: 6,
      price: null,
      supplierQuantity: null,
      outOfStock: false,
      supplierPrice: null,
      finalQuantity: 6,
      unitPrice: null,
      amount: null,
    },
  ],
};

async function open(page: Page, theme: string) {
  await page.addInitScript((th) => {
    try {
      window.localStorage.setItem('haydar.store.theme', th);
    } catch {
      // ignore
    }
  }, theme);
  await page.route('**/api/v1/public/custom-orders/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ORDER) }),
  );
  await page.goto('/o/tok-e2e');
  await expect(page.getByTestId('supplier-order-link')).toBeVisible();
}

test('Copy order puts the whole order on the clipboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, 'modern');
  await page.getByTestId('order-copy').click();
  await expect(page.getByTestId('order-copy')).toHaveText('Copied');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Order #1 for Halal Baraka (Kalbasa)');
  expect(text).toContain('1. Beef kalbasa 500g\n   Ordered 2 box (24 pcs)\n   8801234567890');
  expect(text).toContain('2. Chicken sausage\n   Ordered 6 pcs');
});

test('Download saves the order as a CSV file', async ({ page }) => {
  await open(page, 'modern');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('order-download').click(),
  ]);
  expect(file.suggestedFilename()).toBe('order-1-2026-12-19.csv');
  const csv = readFileSync((await file.path())!, 'utf8');
  expect(csv).toContain('"Beef kalbasa 500g","8801234567890","box",2,24,2');
});

for (const width of [390, 360]) {
  for (const theme of THEMES) {
    test(`buttons fit at ${width}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 360 ? 640 : 844 });
      await open(page, theme);
      for (const id of ['order-copy', 'order-download']) {
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.height).toBeGreaterThanOrEqual(36);
      }
      await page.screenshot({ path: join(DOCS, `${width}-${theme}.png`) });
    });
  }
}
