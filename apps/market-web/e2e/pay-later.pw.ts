import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, type Theme } from './mock-api';

/** Roadmap "Pay later": admins see who owes and by when, and close what was settled another way. */
const SHOTS = resolve(process.cwd(), '../../docs/pay-later');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];

async function open(
  page: Page,
  theme: Theme,
  { role = 'admin', on = true }: { role?: 'admin' | 'employee'; on?: boolean } = {},
) {
  const owed = (id: string, name: string, amount: number, payBy: string, more: object) => ({
    id,
    receiptNo: `HP-${id}`,
    client: { userId: `u-${id}`, name },
    amount,
    total: amount,
    takenAt: '2026-12-29T03:00:00Z',
    payBy,
    overdue: false,
    sentAt: null,
    lines: [{ name: 'Basmati rice 5 kg', quantity: 1 }],
    ...more,
  });
  let items = on
    ? [
        owed('A1B2', 'Dilnoza', 15_500, '2026-12-29', { overdue: true }),
        owed('C3D4', 'Bekzod', 9_000, '2026-12-31', { sentAt: '2026-12-30T01:00:00Z' }),
        owed('E5F6', 'Malika', 6_000, '2027-01-01', {}),
      ]
    : [];
  const settled: { id: string; body: unknown }[] = [];
  const settings = {
    bankName: 'KB국민은행',
    accountNumber: '123-45',
    accountHolder: 'Halal Mart',
    autoApproveTransfers: false,
    autoApproveCoupons: false,
    passMinutes: 30,
    pointsEnabled: false,
    pointsRate: 1,
    unregisteredReports: true,
    scanAnywhere: true,
    joinRadiusM: 40,
    transferDiscount: 0,
    payLater: on,
    payLaterMax: 30_000,
    payLaterDays: 1,
    ready: true,
    located: true,
  };
  const saved: Record<string, unknown>[] = [];
  await mockStore(page, { theme, role });
  await page.route('**/api/v1/checkout/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1\/checkout/, '');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/summary')
      return json({
        waiting: 0,
        notChecked: 0,
        ready: true,
        refundRequests: 0,
        unreadMessages: 0,
        payLater: { on, owing: items.length, overdue: items.filter((i) => i.overdue).length },
      });
    if (path === '/settings') {
      if (req.method() === 'PUT') saved.push(req.postDataJSON() as Record<string, unknown>);
      return json({ settings });
    }
    if (path === '/pay-later')
      return json({
        on,
        max: 30_000,
        days: 1,
        owed: items.reduce((n, i) => n + i.amount, 0),
        overdue: items.filter((i) => i.overdue).length,
        items,
      });
    const settle = /^\/pay-later\/(.+)\/settle$/.exec(path);
    if (settle) {
      settled.push({ id: settle[1]!, body: req.postDataJSON() });
      items = items.filter((i) => i.id !== settle[1]);
      return json({ id: settle[1], status: 'paid' });
    }
    // The rest of Setup (link, speaker, bank SMS) is what the other tests already mock.
    if (/^\/(link|speaker|bank-sms)/.test(path)) return route.fallback();
    return json({
      items: [],
      purchases: [],
      couponOrders: [],
      clients: [{ userId: 'u-A1B2', phone: '+821012345678' }],
      notChecked: { purchases: [], couponOrders: [] },
      open: { toGlance: 0, onHold: 0 },
    });
  });
  return { settled, saved };
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`who still owes (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { settled } = await open(page, theme);
    await page.goto('/app/checkout');
    await page.getByTestId('co-need-later').click();
    const cards = page.getByTestId('pay-later-item');
    await expect(cards).toHaveCount(3);
    await expect(page.getByTestId('pay-later-owed')).toHaveText('₩30,500');
    await expect(cards.first()).toContainText('Dilnoza');
    // A transfer on its way is decided in To check, not here.
    await expect(cards.nth(1).getByTestId('pay-later-paid')).toHaveCount(0);
    await expect(cards.nth(1).getByTestId('pay-later-check')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(SHOTS, `store-${theme}-${width}.png`) });
    await cards.first().getByTestId('pay-later-paid').click();
    await expect(cards.first()).toContainText('Did you get ₩15,500 from Dilnoza?');
    await cards.first().getByTestId('pay-later-note').fill('Cash');
    await cards.first().getByTestId('pay-later-confirm').click();
    await expect(cards).toHaveCount(2);
    expect(settled).toEqual([{ id: 'A1B2', body: { result: 'paid', note: 'Cash' } }]);
    // Items that came back need a word on what happened.
    await cards.last().getByTestId('pay-later-returned').click();
    await cards.last().getByTestId('pay-later-confirm').click();
    expect(settled).toHaveLength(1);
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test('an admin turns it on in Setup, with a limit and days', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { saved } = await open(page, 'modern', { on: false });
  await page.goto('/app/checkout?tab=setup&sub=account');
  await expect(page.getByTestId('pay-later-max')).toHaveCount(0);
  await page.getByTestId('pay-later-on').check();
  await page.getByTestId('pay-later-max').fill('20000');
  await page.getByTestId('pay-later-days').fill('3');
  await page.getByTestId('pay-later-on').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(SHOTS, 'setup-modern-390.png') });
  await page.getByTestId('checkout-setup').getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ payLater: true, payLaterMax: 20_000, payLaterDays: 3 });
});

test('it has no place until it is on, and staff never see who owes', async ({ page }) => {
  await open(page, 'modern', { on: false });
  await page.goto('/app/checkout?tab=payments');
  await expect(page.getByTestId('co-sub-purchases')).toBeVisible();
  await expect(page.getByTestId('co-sub-later')).toHaveCount(0);
  await open(page, 'modern', { role: 'employee' });
  await page.goto('/app/checkout?tab=payments&sub=later');
  await expect(page.getByTestId('co-tab-payments')).toBeVisible();
  await expect(page.getByTestId('pay-later-list')).toHaveCount(0);
});
