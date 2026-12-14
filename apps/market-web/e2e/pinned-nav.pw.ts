import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, THEMES } from './mock-api';

const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots';

/** The tab bar's bottom edge is within 0 to 40px of the screen's bottom. */
async function expectPinned(page: Page) {
  const vh = page.viewportSize()!.height;
  const bar = await page.locator('nav.tabbar').boundingBox();
  expect(bar).not.toBeNull();
  const gap = vh - (bar!.y + bar!.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(40);
  // The page itself never scrolls on phones; only the shell does.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

async function scrollTo(page: Page, where: 'middle' | 'end') {
  await page.locator(SCROLLER).evaluate((el, w) => {
    const max = el.scrollHeight - el.clientHeight;
    el.scrollTop = w === 'end' ? max : max / 2;
  }, where);
  await page.waitForTimeout(150);
}

/**
 * Issue #52 regression guard: on a long page, after using a field or a select, and while
 * scrolling, the tab bar stays at the bottom and never covers the last row.
 */
for (const theme of THEMES) {
  test(`tab bar stays pinned on a long Settings page (${theme})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mockStore(page, { theme });
    await page.goto('/app/settings');
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Look and language' })).toBeVisible();
    expect(
      await page.locator('nav.tabbar').evaluate((el) => getComputedStyle(el).position),
    ).not.toBe('fixed');

    // Make the page at least 3000px long, above the real sections so they stay last.
    await page.locator('main.content').evaluate((el) => {
      const pad = document.createElement('div');
      pad.style.height = '3000px';
      pad.dataset.testid = 'e2e-spacer';
      el.prepend(pad);
    });
    await expectPinned(page);

    const touch = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
    // Use a select and a text field, as on Look and language and Bank SMS.
    for (const field of [
      page.locator('main select').first(),
      page.locator('main input[type=text], main input:not([type])').first(),
    ]) {
      await field.scrollIntoViewIfNeeded();
      await field.focus();
      // The bar hides while typing on touch screens (decided 2026-12-08) and comes back after.
      if (touch) await expect(page.locator('html')).toHaveAttribute('data-typing', '1');
      await field.evaluate((el) => (el as HTMLElement).blur());
      await expect(page.locator('html')).not.toHaveAttribute('data-typing', '1');
      await expect(page.locator('nav.tabbar')).toBeVisible();
      await expectPinned(page);
    }

    await scrollTo(page, 'middle');
    await expectPinned(page);
    await page.screenshot({ path: `${SHOTS}/settings-middle-${theme}.png` });

    await scrollTo(page, 'end');
    await expectPinned(page);
    const bar = (await page.locator('nav.tabbar').boundingBox())!;
    const sections = page.locator('main.content .stack').first().locator(':scope > :last-child');
    const last = (await sections.boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
    await page.screenshot({ path: `${SHOTS}/settings-end-${theme}.png` });
    expect(errors).toEqual([]);
  });
}

test('a new page opens at the top of the shell', async ({ page }) => {
  await mockStore(page);
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.locator('main.content').evaluate((el) => {
    const pad = document.createElement('div');
    pad.style.height = '3000px';
    el.append(pad);
  });
  await scrollTo(page, 'end');
  await page.locator('nav.tabbar a[href$="/app"]').click();
  await expect(page.locator('.today-head h1')).toHaveText('Today');
  expect(await page.locator(SCROLLER).evaluate((el) => el.scrollTop)).toBe(0);
});

/**
 * Decided 2026-12-15 (owner): on iPhone 100vh is the tall viewport (browser bars hidden), so the
 * shell's base min-height: 100vh opened it taller than the screen and the tab bar sat partly below
 * it until the layout changed. Desktop Chromium has no such gap, so the guard is that phones drop
 * the min-height entirely, and that the bar is pinned on first load.
 */
test('the shell has no 100vh min-height on phones, so the bar fits on first load', async ({
  page,
}) => {
  await mockStore(page);
  await page.goto('/app');
  await expect(page.locator('.today-head h1')).toHaveText('Today');
  expect(await page.locator('.shell').evaluate((el) => getComputedStyle(el).minHeight)).toBe('0px');
  await expectPinned(page);
});
