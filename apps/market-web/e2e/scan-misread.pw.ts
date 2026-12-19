import { expect, type Page, test } from '@playwright/test';
import { mockStore } from './mock-api';

const DIR = `${__dirname}/../../../docs/scan-misread`;

/**
 * Decided 2026-12-19 (owner): a pack with barcode 4870259190052 was read as 9150491941670 (its
 * bars backwards, with blur). A code no item has waits a moment; the real code replaces it.
 */
const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

async function open(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockStore(page, { theme: 'modern' });
  await page.route('**/api/v1/market/barcodes/**', (route) => {
    const code = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop()!);
    if (code !== '4870259190052')
      return route.fulfill(json({ code: 'NOT_FOUND', message: 'Not found' }, 404));
    return route.fulfill(
      json({
        unitsPerScan: 1,
        needsCount: false,
        scale: null,
        product: { id: 'p1', name: 'Qurt spicy', productCode: '101615', halalStatus: 'halal' },
      }),
    );
  });
  await page.route('**/api/v1/market/stock?*', (route) =>
    route.fulfill(json({ items: [], nextCursor: null })),
  );
  await page.goto('/app/scan');
}

async function find(page: Page, code: string) {
  await page.getByLabel('Barcode').fill(code);
  await page.getByRole('button', { name: 'Find' }).click();
}

test('a misread is replaced by the real code without showing "no item"', async ({ page }) => {
  await open(page);
  await find(page, '9150491941670');
  await expect(page.getByTestId('scan-checking')).toBeVisible();
  await page.screenshot({ path: `${DIR}/hold-still.png` });
  await find(page, '4870259190052');
  await expect(page.getByTestId('scan-result')).toContainText('Qurt spicy');
  await expect(page.getByTestId('scan-checking')).toBeHidden();
  await page.waitForTimeout(1500);
  await expect(page.getByText('No item has barcode 9150491941670.')).toHaveCount(0);
});

test('a code no item has is shown after a moment, with a reminder to check the digits', async ({
  page,
}) => {
  await open(page);
  await find(page, '9150491941670');
  await expect(page.getByText('No item has barcode 9150491941670.')).toBeVisible();
  await expect(page.getByTestId('check-digits')).toBeVisible();
  await page.getByTestId('check-digits').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${DIR}/no-item-check-digits.png` });
  await expect(page.getByTestId('scan-checking')).toBeHidden();
});
