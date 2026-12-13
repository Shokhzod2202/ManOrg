import { expect, test } from '@playwright/test';
import { mockStore, SCROLLER, THEMES } from './mock-api';

const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots';

/**
 * Issue #52 regression guard: Today keeps the Dec 12 design (header with the date and chips, the
 * Sales card with 3D bars, Profit, Against yesterday and Best sellers), in every look.
 */
for (const theme of THEMES) {
  test.describe(`Today (${theme})`, () => {
    test('shows the header, chips and the full Sales card at the top', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await mockStore(page, { theme });
      await page.goto('/app');

      const head = page.locator('.today-head');
      await expect(head.locator('h1')).toHaveText('Today');
      await expect(head.locator('p.muted').first()).toBeVisible();
      await expect(page.getByTestId('today-clients')).toBeVisible();
      await expect(page.getByTestId('actions-needed')).toBeVisible();
      await expect(page.getByTestId('today-chat')).toBeVisible();
      expect(await page.locator(SCROLLER).evaluate((el) => el.scrollTop)).toBe(0);
      await expect(head).toBeInViewport();

      const card = page.locator('.sales-card');
      await expect(card.getByRole('heading', { name: 'Sales' })).toBeVisible();
      await expect(card.locator('.s3d-col')).toHaveCount(7);
      await expect(card.locator('.mbar-label', { hasText: 'Profit' })).toBeVisible();
      await expect(card.locator('.mbar-label', { hasText: 'Against yesterday' })).toBeVisible();
      await expect(card.getByRole('heading', { name: 'Best sellers' })).toBeVisible();
      await expect(card.locator('.mbar')).toHaveCount(2 + 5);

      // Let the bars finish rising before the picture.
      await page.waitForTimeout(2200);
      await page.screenshot({ path: `${SHOTS}/today-${theme}.png` });
      expect(errors).toEqual([]);
    });

    test('a tapped bar opens its day with Hide, and the bars rise again per period', async ({
      page,
    }) => {
      await mockStore(page, { theme });
      await page.goto('/app');
      const card = page.locator('.sales-card');
      await expect(card.locator('.s3d-col')).toHaveCount(7);

      await card.locator('.s3d-col').nth(4).click();
      const day = page.getByTestId('sales-day');
      await expect(day).toBeVisible();
      await expect(day).toBeInViewport();
      await expect(card.locator('.s3d-col[aria-pressed=true]')).toHaveCount(1);
      await page.getByTestId('sales-day-close').click();
      await expect(day).toBeHidden();

      // A new period draws new bars, so they rise again.
      const first = await card.locator('.s3d-bar').first().elementHandle();
      await card.getByRole('tab', { name: '7 days' }).click();
      await expect(card.getByRole('tab', { name: '7 days' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect.poll(async () => first?.evaluate((el) => el.isConnected)).toBe(false);
    });

    test('just after midnight today is a soft placeholder, not a flat bar', async ({ page }) => {
      await mockStore(page, { theme, todayTotal: 0 });
      await page.goto('/app');
      const card = page.locator('.sales-card');
      await expect(card.locator('.s3d-bar.waiting')).toHaveCount(1);
      await expect(card.getByText('No sales yet today')).toBeVisible();
      await page.waitForTimeout(2200);
      await page.screenshot({ path: `${SHOTS}/today-empty-${theme}.png` });
    });
  });
}
