import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-24 (owner, Handheld checkout upgrade): 4 tabs (Today, Payments, Clients,
 * Setup). Today lists only what needs a person. Auto-confirm sits in Setup. Old ?tab= links work.
 */
const DIR = join(__dirname, '../../../docs/checkout-tabs');
mkdirSync(DIR, { recursive: true });

const now = new Date();
const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000).toISOString();
const purchase = (id: string, status: string, total: number, transfer: number, auto: boolean) => ({
  id,
  receiptNo: id.toUpperCase(),
  status,
  total,
  itemCount: 2,
  couponAmount: 0,
  transferAmount: transfer,
  orderedAt: minutesAgo(40),
  sentAt: minutesAgo(39),
  paidAt: status === 'paid' ? minutesAgo(38) : null,
  checkedAt: null,
  autoApproved: auto,
  transferCheckedAt: null,
  smsReceived: auto,
  smsDepositAmount: auto ? transfer : null,
  reviewedBy: auto ? null : 'Shokhzod',
  rejectReason: null,
  refundedAt: null,
  refundedBy: null,
  refundReason: null,
  pass: null,
  senderName: 'Javohir T.',
  client: { userId: 'u1', name: 'Javohir T.' },
  lines: [{ name: 'Bread', quantity: 2, unitPrice: 3450 }],
});
const PURCHASES = [
  purchase('1d4603', 'paid', 6900, 6555, true),
  purchase('e68486', 'cancelled', 9400, 0, false),
];
const SETTINGS = {
  bankName: 'KB',
  accountNumber: '000000-00-000000',
  accountHolder: 'Shohona',
  autoApproveTransfers: true,
  autoApproveCoupons: true,
  passMinutes: 30,
  pointsEnabled: false,
  pointsRate: 1,
  unregisteredReports: true,
  scanAnywhere: false,
  joinRadiusM: 40,
  transferDiscount: 5,
  ready: true,
  version: 1,
};
const COUPONS = {
  items: [],
  summary: { bought: 2, received: 20000, valueGiven: 24000, used: 0, unused: 24000, rejected: 0 },
  open: { toGlance: 1, onHold: 0, waiting: 0 },
};

async function open(page: Page, url: string, role: 'admin' | 'employee', theme: string) {
  await mockStore(page, { theme: theme as (typeof THEMES)[number], role });
  await page.route('**/api/v1/checkout/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    const body = (b: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (path === '/checkout/summary')
      return body({ waiting: 1, notChecked: 0, ready: true, refundRequests: 1, unreadMessages: 2 });
    if (path === '/checkout/purchases') return body({ purchases: PURCHASES });
    if (path === '/checkout/coupon-orders') return body(COUPONS);
    if (path === '/checkout/transfers')
      return body({
        purchases: [],
        couponOrders: [],
        notChecked: { purchases: [], couponOrders: [] },
      });
    if (path === '/checkout/settings') return body({ settings: SETTINGS });
    if (path === '/checkout/bank-sms')
      return body({
        settings: {
          bank: 'nh',
          suggestedBank: 'nh',
          enabled: true,
          nameLevel: 'normal',
          windowHours: 24,
          configured: true,
          webhookUrl: 'https://example.test/hook',
          secret: null,
          messages: [
            {
              id: 'm1',
              receivedAt: minutesAgo(5),
              amount: 6555,
              depositor: 'TASHTEMIRO',
              result: 'approved',
              matchKind: 'by_hand',
              matchLevel: null,
              matchScore: null,
              amountDiffers: false,
              kind: 'purchase',
              receiptNo: '1D4603',
            },
          ],
        },
      });
    if (path === '/checkout/link') return body({ link: null });
    if (path === '/checkout/speaker') return body({ speaker: null });
    return body({ items: [], purchases: [], messages: [], conversations: [], requests: [] });
  });
  await page.goto(url);
}

for (const theme of THEMES) {
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 640 },
  ]) {
    const tag = `${theme}-${size.width}`;
    test(`checkout tabs for an admin (${tag})`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize(size);
      await open(page, '/app/checkout', 'admin', theme);
      const tabs = page.locator('.co-tabs [role=tab]');
      await expect(tabs).toHaveText([/Today/, /Payments/, /Clients/, /Setup/]);
      await expect(page.getByTestId('co-tab-today')).toHaveAttribute('aria-selected', 'true');
      const needs = page.getByTestId('co-needs-you');
      await expect(needs.getByTestId('co-need-transfers')).toContainText('1');
      await expect(needs.getByTestId('co-need-glance')).toContainText('1');
      await expect(needs.getByTestId('co-need-refunds')).toContainText('1');
      await expect(needs.getByTestId('co-need-messages')).toContainText('2');
      await expect(page.getByTestId('co-today-money')).toContainText('₩6,555');
      await expect(page.getByTestId('co-today-money')).toContainText('1 of 1');
      // Every tab fits on a phone.
      for (const id of ['today', 'payments', 'clients', 'setup']) {
        const box = await page.getByTestId(`co-tab-${id}`).boundingBox();
        expect(box && box.x + box.width).toBeLessThanOrEqual(size.width);
        expect(box && box.x).toBeGreaterThanOrEqual(0);
      }
      // No label is cut off.
      const clipped = await page.locator('.co-tabs [role=tab]').evaluateAll(
        (els) =>
          els.filter((el) => {
            const tab = el.getBoundingClientRect();
            const label = el.querySelector('.co-tab-label')!.getBoundingClientRect();
            return label.left < tab.left - 1 || label.right > tab.right + 1;
          }).length,
      );
      expect(clipped).toBe(0);
      await page.screenshot({ path: join(DIR, `today-${tag}.png`) });

      await needs.getByTestId('co-need-glance').click();
      await expect(page).toHaveURL(/tab=payments&sub=coupons/);
      await expect(page.getByTestId('co-sub-coupons')).toHaveAttribute('aria-selected', 'true');

      await page.getByTestId('co-sub-purchases').click();
      await expect(page.locator('.pill.ok', { hasText: 'Paid' })).toBeVisible();
      await expect(page.locator('.pill.grey', { hasText: 'Cancelled' })).toBeVisible();
      await page.screenshot({ path: join(DIR, `payments-${tag}.png`) });

      await page.getByTestId('co-tab-setup').click();
      await expect(page.getByTestId('co-sub-account')).toHaveAttribute('aria-selected', 'true');
      const sms = page.getByTestId('bank-sms');
      await expect(page.getByTestId('bank-sms-last')).toContainText('Last SMS received');
      await sms.evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: join(DIR, `setup-${tag}.png`) });
      expect(errors).toEqual([]);
    });
  }

  test(`old ?tab= links open the new place (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/app/checkout?tab=messages', 'admin', theme);
    await expect(page.getByTestId('co-tab-clients')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('co-sub-messages')).toHaveAttribute('aria-selected', 'true');
    await page.goto('/app/checkout?tab=coupons');
    await expect(page.getByTestId('co-tab-payments')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('co-sub-coupons')).toHaveAttribute('aria-selected', 'true');
    await page.goto('/app/checkout?tab=transfers');
    await expect(page.getByTestId('co-tab-today')).toHaveAttribute('aria-selected', 'true');
    await page.goto('/app/settings');
    await expect(page.getByTestId('bank-sms-moved')).toBeVisible();
    await page.getByTestId('bank-sms-moved').getByRole('link').click();
    await expect(page.getByTestId('bank-sms')).toBeVisible();
  });

  test(`staff see Today, Payments and Messages only (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/app/checkout?tab=setup', 'employee', theme);
    await expect(page.locator('.co-tabs [role=tab]')).toHaveText([/Today/, /Payments/, /Clients/]);
    await expect(page.getByTestId('co-tab-today')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('co-need-glance')).toHaveCount(0);
    await expect(page.getByTestId('co-need-refunds')).toHaveCount(0);
    await page.getByTestId('co-tab-clients').click();
    await expect(page.getByTestId('co-sub-messages')).toHaveCount(0);
    await expect(page.locator('.co-sub')).toHaveCount(0);
  });
}
