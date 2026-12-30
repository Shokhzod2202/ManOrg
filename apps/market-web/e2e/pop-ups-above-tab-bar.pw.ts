import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-26 (owner): on an iPhone the tab bar covered the buttons of "Make … a Manual
 * supplier?", because the phone shell's scroller is a layer of its own there. Chromium does not do
 * that by itself, so `likeIphone` gives the scroller its own layer and shows the same fault.
 */
const SHOTS = resolve(process.cwd(), '../../docs/pop-ups-above-tab-bar');
const PHONES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
];

const likeIphone = (page: Page) =>
  page.addStyleTag({ content: '.main-col { isolation: isolate; } :root { --safe-bottom: 34px; }' });

/** A tap in the middle of the button reaches the button, clear of the home indicator. */
async function expectTappable(page: Page, button: Locator) {
  await expect(button).toBeVisible();
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const hit = await button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: !!top && (top === el || el.contains(top)), bottom: r.bottom };
  });
  expect(hit.ok).toBe(true);
  expect(hit.bottom).toBeLessThanOrEqual(page.viewportSize()!.height - 34);
}

const SUPPLIER = {
  id: 'sup-1',
  name: 'Assory Group',
  type: 'distributor',
  typeLabel: 'Distributor',
  phone: null,
  address: null,
  logoUrl: null,
};

async function mockSupplier(page: Page) {
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/market/suppliers')
      return json({
        items: [
          {
            linkId: 'link-1',
            status: 'approved',
            organization: SUPPLIER,
            tier: null,
            terms: {
              deliveryWeekdays: [1, 2, 3],
              cutoffDaysBefore: 1,
              cutoffTime: '20:00',
              minOrderValue: null,
            },
            nextDeliveryDays: [],
            autoStockIn: false,
          },
        ],
        nextCursor: null,
      });
    if (path.endsWith('/catalog')) return json({ items: [], promotions: [] });
    if (path === '/market/order-drafts')
      return json({
        items: [
          {
            id: 'draft-1',
            supplier: { id: 'sup-1', name: 'Assory Group' },
            lines: [{ productId: 'p1', name: 'Basmati rice 5 kg', quantity: 3 }],
            lineCount: 1,
            estimatedTotal: 54_000,
            updatedAt: new Date().toISOString(),
          },
        ],
      });
    return route.fallback();
  });
}

for (const size of PHONES)
  for (const theme of THEMES)
    test(`Make Manual supplier and Cancel can be tapped (${theme}, ${size.width})`, async ({
      page,
    }) => {
      mkdirSync(SHOTS, { recursive: true });
      await mockStore(page, { theme });
      await mockSupplier(page);
      await page.setViewportSize(size);
      await page.goto('/app/distributors/sup-1/settings');
      await likeIphone(page);
      await page.getByTestId('supplier-to-manual').click();
      const dialog = page.getByTestId('confirm-dialog');
      await expectTappable(page, dialog.getByTestId('confirm-yes'));
      await expectTappable(page, dialog.getByRole('button', { name: 'Cancel' }));
      await page.screenshot({
        path: resolve(process.env.SHOTS_DIR ?? SHOTS, `manual-${theme}-${size.width}.png`),
      });
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();
    });

test('Discard an order on the truck can be tapped', async ({ page }) => {
  await mockStore(page);
  await mockSupplier(page);
  await page.setViewportSize(PHONES[0]!);
  await page.goto('/app/truck');
  await likeIphone(page);
  await page.getByTestId('discard').click();
  await expectTappable(page, page.getByTestId('confirm-discard'));
  await expectTappable(page, page.getByRole('button', { name: 'Keep it' }));
});

/** Decided 2026-12-26 (owner): the second pop-up the owner found covered, on a Manual supplier. */
for (const size of PHONES)
  test(`Make public and Cancel can be tapped (${size.width})`, async ({ page }) => {
    await mockStore(page);
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      const json = (body: unknown) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      if (path === '/market/custom-suppliers/own-1')
        return json({
          id: 'own-1',
          name: 'Corner mill',
          phone: null,
          note: null,
          archived: false,
          mergedInto: null,
          autoStockIn: false,
          public: false,
          itemCount: 0,
          version: 1,
          items: [],
        });
      if (path.startsWith('/market/custom-suppliers/own-1/')) return json({ items: [] });
      return route.fallback();
    });
    await page.setViewportSize(size);
    await page.goto('/app/suppliers/own/own-1');
    await likeIphone(page);
    await page.getByTestId('share-toggle').click();
    const dialog = page.getByTestId('confirm-dialog');
    await expectTappable(page, dialog.getByTestId('confirm-yes'));
    await expectTappable(page, dialog.getByRole('button', { name: 'Cancel' }));
    await page.screenshot({
      path: resolve(process.env.SHOTS_DIR ?? SHOTS, `public-${size.width}.png`),
    });
  });
