import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, type Theme } from './mock-api';

/** Roadmap "Membership with perks": set it in Setup, see who is a member, give one or end one. */
const SHOTS = resolve(process.cwd(), '../../docs/membership');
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
  let until: string | null = on ? '2027-01-29T03:00:00Z' : null;
  const posts: [string, unknown][] = [];
  const saved: Record<string, unknown>[] = [];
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
    membership: on,
    membershipPrice: 5000,
    membershipDays: 30,
    membershipDiscount: 5,
    ready: true,
    located: true,
  };
  await mockStore(page, { theme, role });
  await page.route('**/api/v1/checkout/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1\/checkout/, '');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/summary')
      return json({ waiting: 0, notChecked: 0, ready: true, refundRequests: 0, unreadMessages: 0 });
    if (path === '/settings') {
      if (req.method() === 'PUT') saved.push(req.postDataJSON() as Record<string, unknown>);
      return json({ settings });
    }
    if (req.method() === 'POST') {
      posts.push([path, req.postDataJSON()]);
      until = path.endsWith('/end') ? null : '2027-01-06T03:00:00Z';
      return json({ until, refunded: 4800 });
    }
    const client = {
      userId: 'u1',
      name: 'Dilnoza',
      phone: '+821012345678',
      joinedAt: '2026-11-02T03:00:00Z',
      left: false,
      lastPurchaseAt: '2026-12-29T03:00:00Z',
      purchases: 9,
      totalSpent: 184_000,
      couponBalance: 12_000,
      memberUntil: until,
    };
    if (path === '/clients')
      return json({
        clients: [client, { ...client, userId: 'u2', name: 'Bekzod', memberUntil: null }],
      });
    if (path === '/clients/u1')
      return json({
        client: {
          couponBalance: 12_000,
          points: 0,
          membership: { on, days: 30, until, unused: until ? 4800 : 0 },
        },
        bankNames: [],
        pointHistory: [],
        purchases: [],
        couponHistory: [],
      });
    return route.fallback();
  });
  return { posts, saved };
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`a client's membership (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { posts } = await open(page, theme);
    await page.goto('/app/checkout?tab=clients');
    const rows = page.getByTestId('client-row');
    await expect(rows.first().getByTestId('client-member')).toBeVisible();
    await expect(rows.nth(1).getByTestId('client-member')).toHaveCount(0);
    await rows.first().getByRole('button', { name: 'Dilnoza' }).click();
    const card = page.getByTestId('client-membership');
    await card.getByTestId('membership-end').click();
    await expect(card).toContainText('₩4,800');
    // Nobody loses a membership without being told why.
    await expect(card.getByTestId('membership-save')).toBeDisabled();
    await card.getByTestId('membership-reason').fill('Moved away');
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(SHOTS, `store-${theme}-${width}.png`) });
    await card.getByTestId('membership-save').click();
    await expect(card).toContainText('Not a member');
    await card.getByTestId('membership-give').click();
    await card.getByTestId('membership-days').fill('7');
    await card.getByTestId('membership-reason').fill('Our neighbour');
    await card.getByTestId('membership-save').click();
    await expect(card.getByTestId('membership-end')).toBeVisible();
    expect(posts).toEqual([
      ['/clients/u1/membership/end', { reason: 'Moved away' }],
      ['/clients/u1/membership', { days: 7, reason: 'Our neighbour' }],
    ]);
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test('an admin turns it on in Setup, with a price, days and percent', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { saved } = await open(page, 'modern', { on: false });
  await page.goto('/app/checkout?tab=setup&sub=account');
  await expect(page.getByTestId('membershipPrice')).toHaveCount(0);
  await page.getByTestId('membership-on').check();
  await page.getByTestId('membershipPrice').fill('3000');
  await page.getByTestId('membershipDiscount').fill('10');
  await page.getByTestId('membership-on').scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(SHOTS, 'setup-modern-390.png') });
  await page.getByTestId('checkout-setup').getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({
    membership: true,
    membershipPrice: 3000,
    membershipDays: 30,
    membershipDiscount: 10,
  });
});

test('a store without one sees nothing of it with its clients', async ({ page }) => {
  await open(page, 'modern', { on: false });
  await page.goto('/app/checkout?tab=clients');
  const row = page.getByTestId('client-row').first();
  await row.getByRole('button', { name: 'Dilnoza' }).click();
  await expect(page.getByTestId('client-points')).toBeVisible();
  await expect(page.getByTestId('client-membership')).toHaveCount(0);
});
