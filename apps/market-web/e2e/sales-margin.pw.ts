import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, SCROLLER, type Theme } from './mock-api';

/** Decided 2026-12-30: Sales reports → By product says what makes money and what hardly sells. */
const SHOTS = resolve(process.cwd(), '../../docs/margin');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const row = (
  label: string,
  units: number,
  total: number,
  profit: number,
  margin: number | null,
) => ({
  key: label,
  productId: label,
  label,
  units,
  total,
  profit,
  margin,
  costedTotal: margin === null ? 0 : total,
  share: Math.round((total / 412000) * 1000) / 10,
});
const REPORT = {
  by: 'product',
  from: '2026-12-01',
  to: '2026-12-30',
  productId: null,
  total: 412000,
  units: 196,
  profit: 109600,
  vat: 36000,
  cost: 230000,
  costedTotal: 379000,
  unpricedUnits: 0,
  uncostedUnits: 11,
  rows: [
    row('Cola 1.5 L', 90, 198000, 40000, 20.2),
    row('Lamb shoulder 1 kg', 12, 170000, 71600, 42.1),
    row('Sumac 100 g', 11, 33000, 0, null),
    row('Fig jam 300 g', 2, 11000, -2000, -18.2),
  ],
};
const SLOW = {
  days: 90,
  newDays: 30,
  value: 108000,
  uncosted: 1,
  items: [
    {
      productId: 'jam',
      name: 'Fig jam 300 g',
      onHand: 18,
      sold: 2,
      lastSoldOn: '2026-12-27',
      daysLeft: 729,
      value: 108000,
    },
    {
      productId: 'rose',
      name: 'Rose water 500 ml',
      onHand: 30,
      sold: 0,
      lastSoldOn: '2026-08-14',
      daysLeft: null,
      value: null,
    },
  ],
};

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`margin per product and slow sellers (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // The bars at once, so the pictures show them full.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockStore(page, { theme });
    await page.route('**/api/v1/market/sales/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(route.request().url().includes('/sales/slow') ? SLOW : REPORT),
      }),
    );
    await page.goto('/app/reports?by=product');
    const products = page.getByTestId('rep-products').locator('button');
    await expect(products).toHaveCount(4);
    await expect(products.first()).toContainText('20.2% margin');
    await page.getByTestId('rep-order-profit').click();
    await expect(products.first()).toContainText('Lamb shoulder');
    // The one sold below its cost comes first, the one with no bought price last.
    await page.getByTestId('rep-order-margin').click();
    await expect(products.first()).toContainText('Fig jam');
    await expect(products.first()).toContainText('-18.2% margin');
    await expect(products.last()).toContainText('no bought price');
    const top = page.getByTestId('rep-order');
    await top.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: resolve(SHOTS, `margin-${theme}-${width}.png`) });

    await page.getByTestId('rep-order-slow').click();
    await expect(page.getByTestId('slow-summary')).toContainText('108,000');
    await expect(page.getByTestId('slow-items')).toContainText('lasts about 729 days');
    await expect(page.getByTestId('slow-items')).toContainText('none sold in 90 days');
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    await top.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: resolve(SHOTS, `slow-${theme}-${width}.png`) });
  });
}
