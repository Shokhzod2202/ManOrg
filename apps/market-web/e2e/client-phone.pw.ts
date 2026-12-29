import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-24 (owner): an admin sees every client's phone and can call them, from the
 * transfers to check and from the client's page. Staff do not.
 */
const DIR = join(__dirname, '../../../docs/client-phone');
mkdirSync(DIR, { recursive: true });
const USER = '44444444-4444-4444-8444-444444444444';
const CLIENT = {
  userId: USER,
  name: 'Tashtemirov Javohir',
  phone: '+821012345678',
  // 02:25 on 26 December in Seoul (issue 147).
  joinedAt: '2026-12-25T17:25:00Z',
  left: false,
  lastPurchaseAt: null,
  purchases: 1,
  totalSpent: 6900,
  couponBalance: 0,
};
const sentAt = new Date(Date.now() - 2 * 60_000).toISOString();

async function open(page: Page, role: 'admin' | 'employee', theme: (typeof THEMES)[number]) {
  const asked: string[] = [];
  await mockStore(page, { theme, role });
  await page.route('**/api/v1/checkout/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    asked.push(path);
    const body = (b: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (path === '/checkout/clients') return body({ clients: [CLIENT] });
    if (path === `/checkout/clients/${USER}`)
      return body({
        client: { couponBalance: 0, points: 0 },
        pointHistory: [],
        purchases: [],
        couponHistory: [],
      });
    if (path === '/checkout/summary') return body({ waiting: 1, notChecked: 0, ready: true });
    if (path === '/checkout/transfers')
      return body({
        purchases: [
          {
            id: 'p1',
            receiptNo: '1D4603',
            status: 'pending_payment',
            total: 6900,
            itemCount: 2,
            couponAmount: 0,
            transferAmount: 6555,
            orderedAt: sentAt,
            sentAt,
            paidAt: null,
            checkedAt: null,
            autoApproved: false,
            transferCheckedAt: null,
            reviewedBy: null,
            rejectReason: null,
            refundedAt: null,
            refundedBy: null,
            refundReason: null,
            pass: null,
            senderName: 'Tsshtemirov Javohir',
            client: { userId: USER, name: CLIENT.name },
            lines: [],
          },
        ],
        couponOrders: [],
        notChecked: { purchases: [], couponOrders: [] },
      });
    return body({ items: [], purchases: [] });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/checkout?tab=transfers');
  return asked;
}

for (const theme of THEMES) {
  test(`admins can call a client (${theme})`, async ({ page }) => {
    await open(page, 'admin', theme);
    const row = page.getByTestId('transfer-row');
    const call = row.getByTestId('call-client');
    await expect(call).toHaveText('📞 010-1234-5678');
    await expect(call).toHaveAttribute('href', 'tel:+821012345678');
    await page.screenshot({ path: join(DIR, `transfer-${theme}.png`) });

    await page.goto('/app/checkout?tab=clients');
    const listed = page.getByTestId('client-row').first();
    await expect(listed).toContainText('joined 26 Dec 2026');
    const link = listed.getByTestId('call-client');
    await expect(link).toHaveText('📞 010-1234-5678');
    await expect(link).toHaveAttribute('href', 'tel:+821012345678');
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: join(DIR, `list-${theme}.png`) });
    await page.getByTestId('client-row').first().locator('button').first().click();
    const button = page.locator('a.call-client.button');
    await expect(button).toHaveText('📞 Call 010-1234-5678');
    await expect(button).toHaveAttribute('href', 'tel:+821012345678');
    await page.screenshot({ path: join(DIR, `client-${theme}.png`) });
  });
}

test('staff see no phone numbers and never load them', async ({ page }) => {
  const asked = await open(page, 'employee', 'modern');
  await expect(page.getByTestId('transfer-row')).toBeVisible();
  await expect(page.getByTestId('call-client')).toHaveCount(0);
  expect(asked).not.toContain('/checkout/clients');
});
