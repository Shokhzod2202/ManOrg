import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, SCROLLER, seoulDay, type Theme } from './mock-api';

/** Decided 2026-12-30: a distributor's reports open on what it delivered, by store and product. */
const SHOTS = resolve(process.cwd(), '../../docs/delivery-trends');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const row = (id: string, name: string, total: number, previousTotal: number) => ({
  id,
  name,
  total,
  units: Math.round(total / 5000),
  previousTotal,
  previousUnits: Math.round(previousTotal / 5000),
  change: previousTotal ? Math.round(((total - previousTotal) / previousTotal) * 100) : null,
  lastOn: total ? seoulDay(-2) : seoulDay(-41),
});
const STORES = [
  row('s-1', 'Mezana Market', 2140000, 1890000),
  row('s-2', 'Corner Halal Mart', 1220000, 1960000),
  row('s-3', 'Silk Road Foods', 380000, 0),
  row('s-4', 'Ansan Green Store', 0, 640000),
];
const PRODUCTS = [
  row('p-1', 'Basmati rice 5 kg', 1680000, 1720000),
  row('p-2', 'Lamb shoulder 1 kg', 1310000, 980000),
  row('p-3', 'Medjool dates 1 kg', 750000, 1790000),
];

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`what a distributor delivered (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockStore(page, { theme, orgType: 'distributor' });
    await page.route('**/api/v1/market/delivery-trends**', (route) => {
      const q = new URL(route.request().url()).searchParams;
      const days = Number(q.get('days'));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          days,
          from: seoulDay(1 - days),
          to: seoulDay(0),
          previous: { from: seoulDay(1 - 2 * days), to: seoulDay(-days) },
          total: 3740000,
          units: 748,
          previousTotal: 4490000,
          previousUnits: 898,
          change: -17,
          byDate: Array.from({ length: days }, (_, i) => ({
            date: seoulDay(i + 1 - days),
            total: i % 7 === 3 ? 0 : 90000 + ((i * 37) % 11) * 14000,
          })),
          stores: q.get('storeId') ? STORES.slice(0, 1) : STORES,
          products: PRODUCTS,
        }),
      });
    });
    await page.goto('/app/reports');
    await expect(page.getByTestId('trend-summary')).toContainText('3,740,000');
    const stores = page.getByTestId('trend-stores').locator('button');
    await expect(stores).toHaveCount(4);
    await expect(stores.first()).toContainText('Mezana Market');
    await page.screenshot({ path: resolve(SHOTS, `trends-${theme}-${width}.png`) });

    // By money: the store that lost the most comes first, also when it still buys.
    await page.getByTestId('trend-fell').click();
    await expect(stores.first()).toContainText('Corner Halal Mart');
    await expect(stores.nth(1)).toContainText('▼ 100%');
    await stores.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: resolve(SHOTS, `fell-${theme}-${width}.png`) });
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);

    await stores.first().click();
    await expect(page.getByTestId('trend-only')).toContainText('Corner Halal Mart');
    await expect(page.getByTestId('trend-stores')).toHaveCount(0);
    await expect(page.getByTestId('trend-products').locator('button')).toHaveCount(3);
    await page.getByTestId('trend-90').click();
    await expect(page.getByTestId('trend-summary')).toContainText('One bar is a week.');

    // What was sold on the spot is still there.
    await page.getByTestId('rep-spot').click();
    await expect(page.getByTestId('rep-day')).toBeVisible();
  });
}
