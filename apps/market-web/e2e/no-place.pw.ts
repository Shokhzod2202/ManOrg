import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Issue 146: Checkout → Setup warns when the store has no saved place, because HayPay can then
 * never find a client inside the store, and leads to where it is set.
 */
const DIR = join(__dirname, '../../../docs/store-no-place');
mkdirSync(DIR, { recursive: true });

async function open(page: Page, theme: (typeof THEMES)[number], located: boolean) {
  await mockStore(page, { theme });
  await page.route('**/api/v1/checkout/settings', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        settings: {
          bankName: 'KB국민은행',
          accountNumber: '123456-01-234567',
          accountHolder: 'Shohona',
          autoApproveTransfers: false,
          autoApproveCoupons: false,
          passMinutes: 30,
          pointsEnabled: false,
          pointsRate: 1,
          unregisteredReports: true,
          scanAnywhere: false,
          joinRadiusM: 40,
          transferDiscount: 0,
          ready: true,
          located,
          version: 1,
        },
      }),
    }),
  );
  await page.goto('/app/checkout?tab=setup');
  await expect(page.getByTestId('checkout-setup')).toBeVisible();
}

for (const theme of THEMES) {
  test(`Setup warns when the store has no saved place (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, theme, false);
    const warning = page.getByTestId('no-place');
    await expect(warning).toContainText('clients cannot scan here');
    const link = warning.getByRole('link', { name: 'Set the location' });
    await expect(link).toHaveAttribute('href', /\/app\/organization#location$/);
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: join(DIR, `setup-${theme}.png`) });
    // Scanning from anywhere still works without a place; only connecting by itself does not.
    await page.getByTestId('scan-anywhere').check({ force: true });
    await expect(warning).toContainText('cannot connect clients');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(wide).toBe(false);
  });
}

test('no warning once the place is saved', async ({ page }) => {
  await open(page, 'modern', true);
  await expect(page.getByTestId('no-place')).toHaveCount(0);
});
