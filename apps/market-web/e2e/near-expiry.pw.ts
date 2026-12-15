import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

const DIR = join(__dirname, '../../../docs/near-expiry');

const LOTS = {
  windowDays: 7,
  items: [
    {
      lotId: 'lot-old',
      product: { id: 'p-yogurt', name: 'Yogurt' },
      location: { name: 'Fridge' },
      quantity: 2,
      expiresOn: '2026-12-10',
      daysLeft: -5,
      expired: true,
    },
    {
      lotId: 'lot-milk',
      product: { id: 'p-milk', name: 'Milk 1 L' },
      location: { name: 'Main' },
      quantity: 3,
      expiresOn: '2026-12-18',
      daysLeft: 3,
      expired: false,
    },
  ],
  nextCursor: null,
};

async function openNearExpiry(page: Page, theme: Theme) {
  await mockStore(page, { theme });
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  const stock = {
    items: [
      { productId: 'p-milk', name: 'Milk 1 L', onHand: 30, needsCount: false, lots: [] },
      { productId: 'p-yogurt', name: 'Yogurt', onHand: 2, needsCount: false, lots: [] },
    ],
    nextCursor: null,
  };
  await page.route('**/api/v1/market/stock**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/market/stock/expiring')) return route.fulfill(json(LOTS));
    if (path.endsWith('/market/stock/settings')) {
      return route.fulfill(
        json({ expiryAlertDays: [7, 3, 1], autoReceiveDeliveries: false, nearExpiryDays: null }),
      );
    }
    if (path.endsWith('/market/stock/out')) return route.fulfill(json({ recorded: 1 }));
    if (path.endsWith('/market/stock')) return route.fulfill(json(stock));
    return route.fallback();
  });
  await page.goto('/app/inventory?view=expiring');
  await expect(page.getByTestId('near-expiry')).toBeVisible();
  await expect(page.getByText('Expired · -5')).toBeVisible();
  await expect(page.getByText('3 days left')).toBeVisible();
}

for (const theme of ['modern', 'night'] as const) {
  test(`near expiry list and write-off confirm (${theme})`, async ({ page }) => {
    mkdirSync(DIR, { recursive: true });
    await openNearExpiry(page, theme);
    await page.screenshot({ path: join(DIR, `${theme}-list.png`) });
    await page.getByTestId('write-off-lot-milk').click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog.getByTestId('confirm-line')).toHaveText('Write off: removes 3 → 27');
    await expect(dialog).toContainText('Milk 1 L');
    await expect(dialog).toContainText('Batch expires');
    await page.screenshot({ path: join(DIR, `${theme}-confirm.png`) });
    const yes = await page.getByTestId('confirm-yes').boundingBox();
    expect(yes).toBeTruthy();
    expect(yes!.y + yes!.height).toBeLessThanOrEqual(844);
  });
}
