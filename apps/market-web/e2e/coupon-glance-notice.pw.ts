import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-24 (owner, checkout plan PR 4): a coupon a bank SMS confirmed without a clean
 * match tells the admins; the notice opens Payments → Coupons, and it has its own row in
 * Who gets notifications (admins only: coupons are money).
 */
const DIR = join(__dirname, '../../../docs/coupon-glance-notice');
mkdirSync(DIR, { recursive: true });
const at = new Date(Date.now() - 3 * 60_000).toISOString();
const NOTICES = [
  {
    id: 'n1',
    organizationId: 'org-e2e',
    type: 'checkout.coupon_glance',
    payload: { couponOrderId: 'c1', amount: 9000, paid: 8700, amountDiffers: true },
    details: null,
    readAt: null,
    createdAt: at,
  },
  {
    id: 'n2',
    organizationId: 'org-e2e',
    type: 'checkout.coupon_glance',
    payload: { couponOrderId: 'c2', amount: 7300, paid: 7300, amountDiffers: false },
    details: null,
    readAt: null,
    createdAt: at,
  },
];
const off = { app: false, telegram: false };
const usual = {
  admin: { app: true, telegram: true },
  employee: off,
  people: [] as string[],
};

for (const theme of THEMES) {
  test(`coupon glance notice (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockStore(page, { theme });
    await page.route('**/api/v1/notifications**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: NOTICES, unread: 2 }),
      }),
    );
    await page.route('**/api/v1/notification-settings', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          version: 1,
          people: [],
          types: [
            {
              type: 'checkout.coupon_glance',
              group: 'checkout',
              audience: 'admins',
              employees: false,
              custom: false,
              rule: usual,
              usual,
            },
          ],
        }),
      }),
    );
    await page.goto('app/notifications');
    const deposit = page.getByText(
      'A coupon of ₩9,000 was approved by a bank SMS, but the deposit was ₩8,700.',
    );
    await expect(deposit).toBeVisible();
    await expect(
      page.getByText(
        'A coupon was approved by a bank SMS, but the depositor name differs. Glance at it.',
      ),
    ).toBeVisible();
    await page.screenshot({ path: join(DIR, `notices-${theme}.png`) });

    await page.goto('app/organization/notifications');
    await expect(
      page.getByText('A coupon was approved by a bank SMS, and the amount or the name differs'),
    ).toBeVisible();
    await page.screenshot({ path: join(DIR, `settings-${theme}.png`) });
  });
}
