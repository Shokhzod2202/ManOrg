import { expect, test } from '@playwright/test';
import { mockStore } from './mock-api';

const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots';

/**
 * Phone-width Scan card: Log Count sits with Stock in / Sold / Write off, and a short sale
 * shows Needs count. The picture committed under docs/ is taken from this card.
 */
test('Scan card shows Log Count and Needs count', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockStore(page);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/api/v1/market/barcodes/**', (route) =>
    route.fulfill(
      json({
        unitsPerScan: 1,
        needsCount: true,
        scale: null,
        product: {
          id: 'p1',
          name: 'Basmati rice 5 kg',
          productCode: 'RICE-5',
          halalStatus: 'halal',
        },
      }),
    ),
  );
  await page.route('**/api/v1/market/stock?*', (route) =>
    route.fulfill(
      json({
        items: [
          {
            productId: 'p1',
            name: 'Basmati rice 5 kg',
            productCode: 'RICE-5',
            onHand: 0,
            needsCount: true,
            nearestExpiry: null,
            expired: false,
            lots: [],
          },
        ],
        nextCursor: null,
      }),
    ),
  );

  await page.goto('/app/scan');
  await page.getByLabel('Barcode').fill('8801111222333');
  await page.getByRole('button', { name: 'Find' }).click();

  const card = page.getByTestId('scan-result');
  await expect(card.getByRole('heading', { name: 'Basmati rice 5 kg' })).toBeVisible();
  await expect(card.getByTestId('needs-count')).toHaveText('Needs count');
  await expect(card.getByTestId('scan-move-receive')).toHaveText('Stock in');
  await expect(card.getByTestId('scan-move-sale')).toHaveText('Sold');
  await expect(card.getByTestId('scan-move-waste')).toHaveText('Write off');
  await expect(card.getByTestId('scan-move-count')).toHaveText('Log Count');
  await card.getByTestId('scan-move-count').click();
  await expect(card.getByText('Counted', { exact: true })).toBeVisible();
  await card.screenshot({ path: `${SHOTS}/scan-log-count.png` });
  expect(errors).toEqual([]);
});
