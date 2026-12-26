import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, type Theme } from './mock-api';

/**
 * A 34px home-indicator inset, the way an iPhone reports it. Chromium cannot set env(), and
 * a style attribute set before hydration is dropped, so the inset is applied once the shell
 * is on screen. The shim and Telegram's device inset are the same edge and must not be added.
 */
async function deviceInset(page: Page, px = 34) {
  await page.locator('nav.tabbar').waitFor();
  await page.addStyleTag({
    content: `:root{--safe-area-inset-bottom:${px}px;--tg-safe-area-inset-bottom:${px}px;--tg-content-safe-area-inset-bottom:0px}`,
  });
}

async function padding(page: Page) {
  return page.locator('nav.tabbar').evaluate((el) => getComputedStyle(el).paddingBottom);
}

/** The lowest label sits fully above the home-indicator band. */
async function expectLabelsAboveInset(page: Page, inset: number) {
  const vh = page.viewportSize()!.height;
  const labels = page.locator('nav.tabbar .tab-label');
  const count = await labels.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const box = (await labels.nth(i).boundingBox())!;
    expect(vh - (box.y + box.height)).toBeGreaterThanOrEqual(inset);
  }
  const bar = (await page.locator('nav.tabbar').boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(0);
  expect(bar.y + bar.height).toBeLessThanOrEqual(vh + 1);
}

test('viewport-fit=cover is on the page', async ({ page }) => {
  await mockStore(page);
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  const viewport = await page.locator('meta[name=viewport]').getAttribute('content');
  expect(viewport).toContain('viewport-fit=cover');
});

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`tab labels clear a 34px home indicator (${theme})`, async ({ page }) => {
    await mockStore(page, { theme });
    await page.goto('/app/settings');
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await deviceInset(page);
    expect(await padding(page)).toBe('34px');
    const metrics = await page.locator('nav.tabbar').evaluate((el) => {
      const bar = getComputedStyle(el);
      const face = getComputedStyle(el, '::before');
      return {
        height: bar.height,
        paddingTop: bar.paddingTop,
        bottom: bar.bottom,
        faceHeight: face.height,
        radius: face.borderRadius,
      };
    });
    // Bakery Modern: 66px pill, 6px pad, 26px corners, 10px above the safe area.
    // Classic: the Bakery 58px row, flush, with the safe area painted inside the bar.
    if (theme === 'classic') {
      expect(metrics.height).toBe('92px');
      expect(metrics.paddingTop).toBe('0px');
      expect(metrics.bottom).toBe('0px');
    } else {
      expect(metrics.height).toBe('100px');
      expect(metrics.paddingTop).toBe('6px');
      expect(metrics.bottom).toBe('10px');
      expect(metrics.faceHeight).toBe('66px');
      expect(metrics.radius).toBe('26px');
    }
    const vh = page.viewportSize()!.height;
    const bar = (await page.locator('nav.tabbar').boundingBox())!;
    const gap = vh - (bar.y + bar.height);
    if (theme === 'classic') expect(gap).toBeLessThanOrEqual(1);
    else expect(gap).toBeCloseTo(10, 0);
    // The raised Scan button sticks out above the pill and does not grow the bar.
    if (theme !== 'classic') {
      const fab = (await page.locator('nav.tabbar .fab').boundingBox())!;
      expect(fab.y).toBeLessThan(bar.y);
      expect(bar.height).toBeCloseTo(100, 0);
    }
    await expectLabelsAboveInset(page, 34);
    expect(
      await page.locator('nav.tabbar').evaluate((el) => getComputedStyle(el).position),
    ).not.toBe('fixed');
  });
}

test('the last settings row stays above the taller bar', async ({ page }) => {
  await mockStore(page);
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await deviceInset(page);
  await page.locator(SCROLLER).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(150);
  const bar = (await page.locator('nav.tabbar').boundingBox())!;
  const last = page.locator('main.content .stack').first().locator(':scope > :last-child');
  const box = (await last.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
});

test('the phone shell stays inside the viewport', async ({ page }) => {
  await mockStore(page, { orgType: 'distributor' });
  await page.goto('/app');
  await expect(page.locator('nav.tabbar')).toBeVisible();
  const vh = page.viewportSize()!.height;
  const shell = (await page.locator('.shell').boundingBox())!;
  expect(shell.y).toBeGreaterThanOrEqual(0);
  expect(shell.y + shell.height).toBeLessThanOrEqual(vh + 1);
  const height = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--app-height').trim(),
  );
  expect(height).toBe(`${vh}px`);
  for (const sel of ['html', 'body', '.shell']) {
    const transform = await page
      .locator(sel)
      .first()
      .evaluate((el) => getComputedStyle(el).transform);
    expect(transform === 'none').toBe(true);
  }
});

/** The top of the iPhone's home line: 5px tall, 8px above the screen edge. */
const HOME_LINE_TOP = 13;

for (const orgType of ['contractor', 'distributor'] as const) {
  for (const theme of ['modern', 'warm', 'night'] as const satisfies readonly Theme[]) {
    test(`the iPhone home-screen bar sits as low as the Bakery bar (${orgType}, ${theme})`, async ({
      page,
    }) => {
      await mockStore(page, { orgType, theme });
      await page.goto('/app/settings');
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      await page.evaluate(() => document.documentElement.classList.add('ios-standalone'));
      // Decided 2026-12-27 (owner): 10px above the edge, whatever inset the phone reports.
      for (const inset of [0, 34]) {
        await deviceInset(page, inset);
        const vh = page.viewportSize()!.height;
        const bar = (await page.locator('nav.tabbar').boundingBox())!;
        expect(bar.height).toBeCloseTo(66, 0);
        expect(vh - (bar.y + bar.height)).toBeCloseTo(10, 0);
        await expectLabelsAboveInset(page, HOME_LINE_TOP);
      }
      // The last row still clears the bar.
      await page.locator(SCROLLER).evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await page.waitForTimeout(150);
      const bar = (await page.locator('nav.tabbar').boundingBox())!;
      const last = page.locator('main.content .stack').first().locator(':scope > :last-child');
      const box = (await last.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
      // Telegram's own chrome is still added.
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--tg-content-safe-area-inset-bottom', '20px');
      });
      expect(await padding(page)).toBe('20px');
    });
  }
}

test('Classic keeps a 20px floor on an iPhone home screen, and a real inset replaces it', async ({
  page,
}) => {
  await mockStore(page, { orgType: 'distributor', theme: 'classic' });
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.evaluate(() => document.documentElement.classList.add('ios-standalone'));
  // Chromium's env() is 0. The floor lifts the labels; it must not stack on a real inset.
  expect(await padding(page)).toBe('20px');
  await expectLabelsAboveInset(page, 20);
  await deviceInset(page);
  expect(await padding(page)).toBe('34px');
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--tg-content-safe-area-inset-bottom', '20px');
  });
  expect(await padding(page)).toBe('54px');
});

test('distributor tabs use the same inset and are not double-counted', async ({ page }) => {
  await mockStore(page, { orgType: 'distributor' });
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await deviceInset(page);
  // The Orders tab is Map since 2026-12-15 (owner); orders sit on Today.
  await expect(page.locator('nav.tabbar .tab-label')).toHaveText([
    'Today',
    'Map',
    'Stores',
    'Warehouse',
    'More',
  ]);
  // The shim and Telegram's device inset are both 34px. Padding stays 34, not 68.
  expect(await padding(page)).toBe('34px');
  await expectLabelsAboveInset(page, 34);

  await page.evaluate(() => {
    document.documentElement.style.setProperty('--tg-content-safe-area-inset-bottom', '20px');
  });
  // Telegram's own chrome is added once, on top of the single device inset.
  expect(await padding(page)).toBe('54px');
  await expectLabelsAboveInset(page, 54);
});
