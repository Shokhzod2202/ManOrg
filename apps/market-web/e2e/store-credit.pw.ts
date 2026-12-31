import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, SCROLLER, seoulDay, type Theme } from './mock-api';

/** Decided 2026-12-30: a distributor's credit limit per store, and the store's order review. */
const SHOTS = resolve(process.cwd(), '../../docs/credit-limits');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const TERMS = {
  deliveryWeekdays: [1, 2, 3, 4, 5],
  cutoffDaysBefore: 1,
  cutoffTime: '18:00',
  minOrderValue: null,
};
const noSideScroll = async (page: Page) =>
  expect(
    await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`a distributor sets a store’s credit limit (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockStore(page, { theme, orgType: 'distributor' });
    let credit = {
      limit: null as number | null,
      block: false,
      owed: 1240000,
      onOrder: 380000,
      left: null as number | null,
    };
    const saved: unknown[] = [];
    await page.route('**/api/v1/**', (route) => {
      const r = route.request();
      const path = new URL(r.url()).pathname.replace(/^.*\/api\/v1/, '');
      if (path === '/market/customers')
        return json(route, {
          items: [
            {
              linkId: 'link-1',
              status: 'approved',
              organization: { id: 's-1', name: 'Mezana Market', typeLabel: 'Store' },
              tier: null,
              terms: TERMS,
              storeApproval: false,
              version: 1,
            },
          ],
        });
      if (path === '/market/price-tiers' || path === '/orders') return json(route, { items: [] });
      if (path === '/telegram-groups')
        return json(route, { available: true, botUsername: 'bot', items: [] });
      if (path === '/market/customers/link-1/credit/suggestion')
        return json(route, {
          days: 90,
          paidBack: 1410000,
          usualDelivery: 320000,
          suggested: 1730000,
        });
      if (path === '/market/customers/link-1/credit') {
        if (r.method() === 'PUT') {
          const body = r.postDataJSON() as { limit: number | null; block: boolean };
          saved.push(body);
          credit = {
            ...credit,
            ...body,
            left: body.limit === null ? null : body.limit - credit.owed - credit.onOrder,
          };
        }
        return json(route, credit);
      }
      return route.fallback();
    });
    await page.goto('/app/customers/s-1?tab=terms');
    const card = page.getByTestId('store-credit');
    await expect(card.getByTestId('credit-owed')).toHaveText('₩1,240,000');
    await expect(card.getByTestId('credit-on-order')).toHaveText('₩380,000');
    await expect(card.getByTestId('credit-save')).toBeDisabled();
    // The suggestion only fills the field; it is gone once the field says the same.
    const hint = card.getByTestId('credit-suggestion');
    await expect(hint).toContainText('₩1,730,000');
    await noSideScroll(page);
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: resolve(SHOTS, `suggested-${theme}-${width}.png`) });
    await hint.getByTestId('credit-suggestion-use').click();
    await expect(card.getByTestId('credit-limit')).toHaveValue('1730000');
    await expect(hint).toBeHidden();
    expect(saved).toEqual([]);
    await card.getByTestId('credit-limit').fill('2000000');
    await card.getByTestId('credit-save').click();
    await expect(card.getByTestId('credit-left')).toHaveText('₩380,000');
    await card.scrollIntoViewIfNeeded();
    await noSideScroll(page);
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: resolve(SHOTS, `limit-${theme}-${width}.png`) });
    await card.getByTestId('credit-limit').fill('1500000');
    await card.getByRole('switch').click();
    await card.getByTestId('credit-save').click();
    await expect(card).toContainText('Over the limit');
    await expect(card.getByTestId('credit-left')).toHaveText('₩120,000');
    expect(saved).toEqual([
      { limit: 2000000, block: false },
      { limit: 1500000, block: true },
    ]);
  });

  test(`the order review says what is left, or how far over (${theme} ${width})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await mockStore(page, { theme });
    let credit = { limit: 100000, block: false, owed: 60000, onOrder: 0, left: 40000 };
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      if (path === '/market/suppliers/sup-1/credit') return json(route, credit);
      if (path === '/market/suppliers/sup-1/catalog')
        return json(route, {
          items: [
            {
              id: 'p1',
              name: 'Basmati rice 5 kg',
              productCode: null,
              packQuantity: null,
              packUnit: null,
              caseQuantity: null,
              sellUnit: 'item',
              halalStatus: 'unknown',
              available: true,
              anchorPrice: 24000,
              regularPrice: 24000,
              yourPrice: 24000,
              expiryDate: null,
              halalCertUntil: null,
              imageUrl: null,
              starred: false,
            },
          ],
          promotions: [],
        });
      if (path === '/market/suppliers')
        return json(route, {
          items: [
            {
              linkId: 'link-1',
              status: 'approved',
              organization: {
                id: 'sup-1',
                name: 'Haydar Wholesale',
                type: 'distributor',
                typeLabel: 'Distributor',
                phone: null,
                address: null,
              },
              tier: null,
              terms: TERMS,
              nextDeliveryDays: [
                { date: seoulDay(1), orderBy: { date: seoulDay(0), time: '18:00' }, open: true },
              ],
              autoStockIn: false,
            },
          ],
        });
      return route.fallback();
    });
    const review = async (times: number) => {
      await page.goto('/app/order?supplier=sup-1');
      const plus = page.locator('.order-form .stepper > button:last-child').first();
      for (let i = 0; i < times; i++) await plus.click();
      await page.getByTestId('review-open').click();
      await expect(page.getByTestId('review')).toBeVisible();
      // Place order stays on the screen and can be pressed: the server decides.
      const button = page.getByTestId('place-order');
      await expect(button).toBeEnabled();
      const box = (await button.boundingBox())!;
      const bar = (await page.locator('nav.tabbar').boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
      return page.getByTestId('credit-line');
    };
    await expect(await review(1)).toHaveText('Credit left after this order₩16,000');
    await expect(await review(2)).toContainText('₩8,000 over your credit limit. The supplier');
    await page.screenshot({ path: resolve(SHOTS, `review-${theme}-${width}.png`) });
    credit = { ...credit, block: true };
    await expect(await review(2)).toContainText('Pay something first, or order less.');
  });
}
