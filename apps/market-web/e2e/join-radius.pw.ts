import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-21 (owner): a HayPay client within the store's radius of its pin is connected
 * to the store by themselves. 40 m by default; the store admin changes it in Checkout → Setup.
 */
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots';
const DOCS = join(__dirname, '../../../docs/store-join-radius');

const SETTINGS = {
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
  version: 1,
};

for (const theme of THEMES) {
  test(`Checkout → Setup: connect clients within 40 m, editable (${theme})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mockStore(page, { theme });
    const saved: unknown[] = [];
    await page.route('**/api/v1/checkout/settings', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        saved.push(body);
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ settings: { ...SETTINGS, ...body } }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ settings: SETTINGS }),
      });
    });
    await page.goto('/app/checkout?tab=setup');
    const radius = page.getByTestId('join-radius');
    await expect(radius).toHaveValue('40');
    await expect(page.getByText('within 40 m of your store’s pin')).toBeVisible();
    await radius.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/join-radius-${theme}.png`, scale: 'css' });
    if (theme === 'modern') {
      mkdirSync(DOCS, { recursive: true });
      await page.screenshot({ path: join(DOCS, 'setup-radius.png'), scale: 'css' });
    }
    await radius.fill('60');
    await expect(page.getByText('within 60 m of your store’s pin')).toBeVisible();
    await page.getByRole('button', { name: 'Save' }).first().click();
    await expect.poll(() => saved.length).toBe(1);
    expect(saved[0]).toMatchObject({ joinRadiusM: 60, scanAnywhere: false });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(wide).toBe(false);
    expect(errors).toEqual([]);
  });
}
