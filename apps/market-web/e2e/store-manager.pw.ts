import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, seoulDay, THEMES } from './mock-api';

/**
 * Decided 2026-12-26 (owner): a store has a Manager role. Managers log their hours and run the
 * store like an admin, without payments, expenses, sales reports, people, shift approvals and
 * organization settings. Admins log no hours.
 */
const SHOTS = resolve(process.env.SHOTS_DIR ?? resolve(process.cwd(), '../../docs/store-manager'));

/** What only admins may read or do: a Manager's screens must not even ask for it. */
const ADMIN_ONLY = [
  /^\/finance\/summary/,
  /^\/payments/,
  /^\/settlements/,
  /^\/market\/sales\//,
  /^\/market\/expenses/,
  /^\/agent-keys/,
  /^\/checkout\/(settings|link|coupon-offers|refund-requests|coupon-groups|bank-sms)/,
  /^\/market\/documents/,
  /^\/members\/invites/,
  /^\/applications/,
  /^\/organization\/(employee-access|notification)/,
];

const plan = {
  employee: { id: 'u-mal', name: 'Malika' },
  days: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startTime: '09:00', endTime: '18:00' })),
};
const member = (id: string, name: string, over: object = {}) => ({
  id,
  role: 'employee',
  manager: false,
  status: 'active',
  owner: false,
  worksShifts: true,
  title: null,
  workRoles: [],
  version: 3,
  user: { id: `u-${id}`, name, email: `${id}@example.test` },
  ...over,
});

async function mockWork(page: Page) {
  const asked: string[] = [];
  const patches: { path: string; body: unknown }[] = [];
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    asked.push(path);
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/punch/card')
      return json({
        serverTime: `${seoulDay()}T05:05:00.000Z`,
        status: 'working',
        allowedActions: ['pause', 'end'],
        current: { startedAt: `${seoulDay()}T00:02:00.000Z`, workedMinutes: 220 },
        todayPlan: {
          startDate: seoulDay(),
          endDate: seoulDay(),
          startTime: '09:00',
          endTime: '18:00',
        },
      });
    if (path === '/shifts' && req.method() === 'GET') return json({ items: [plan] });
    if (path === '/dashboard/shifts')
      return json({
        employees: [
          {
            employee: plan.employee,
            color: 0,
            removedOn: null,
            days: [
              {
                date: seoulDay(),
                sessions: [
                  {
                    startedAt: `${seoulDay()}T00:05:00Z`,
                    endedAt: null,
                    status: 'working',
                    events: [],
                  },
                ],
                planned: null,
                workedMinutes: 0,
                flags: [],
              },
            ],
          },
        ],
      });
    if (path === '/work-hours')
      return json({
        month: seoulDay().slice(0, 7),
        people: [
          {
            employee: { id: 'user-e2e', name: 'Shokhzod Test' },
            removedOn: null,
            minutes: 5040,
            daysWorked: 11,
            unfinished: 0,
            openSince: [],
            days: [],
            advances: { total: 0, items: [] },
            hourlyRate: null,
            laborCost: null,
          },
        ],
        totals: { minutes: 5040, advances: 0 },
        today: seoulDay(),
      });
    if (path === '/checkout/summary')
      return json({
        waiting: 0,
        notChecked: 0,
        ready: false,
        refundRequests: 2,
        unreadMessages: 0,
      });
    if (path === '/checkout/transfers')
      return json({
        purchases: [],
        couponOrders: [],
        notChecked: { purchases: [], couponOrders: [] },
      });
    if (path === '/checkout/coupon-orders')
      return json({
        items: [],
        summary: { bought: 0, received: 0, valueGiven: 0, used: 0, unused: 0, rejected: 0 },
        open: { toGlance: 1, onHold: 0, waiting: 0 },
      });
    if (path === '/checkout/purchases') return json({ purchases: [] });
    if (path === '/checkout/clients')
      return json({
        clients: [
          {
            userId: 'c1',
            name: 'Aziza',
            phone: '+821012345678',
            joinedAt: '2026-12-01T00:00:00Z',
            left: false,
            lastPurchaseAt: null,
            purchases: 1,
            totalSpent: 12000,
            couponBalance: 5000,
          },
        ],
      });
    if (path === '/checkout/clients/c1')
      return json({
        client: { couponBalance: 5000, points: 40 },
        bankNames: [],
        pointHistory: [],
        purchases: [],
        couponHistory: [],
      });
    if (path === '/market/suppliers')
      return json({
        items: [
          {
            linkId: 'l1',
            status: 'approved',
            organization: {
              id: 'sup-1',
              name: 'Food Link',
              type: 'distributor',
              typeLabel: 'Distributor',
              phone: null,
              address: null,
              logoUrl: null,
            },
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
      });
    if (path === '/market/stock/settings')
      return json({
        expiryAlertDays: [7, 3, 1],
        autoReceiveDeliveries: false,
        nearExpiryDays: null,
      });
    if (path === '/market/stock/expiring') return json({ windowDays: 7, items: [] });
    if (path.endsWith('/catalog')) return json({ items: [], promotions: [] });
    if (path.endsWith('/shared'))
      return json({
        role: 'buyer',
        partner: { id: 'sup-1', name: 'Food Link' },
        documents: [],
        buyerDetails: {},
        changes: [],
      });
    if (path === '/finance/deliveries')
      return json({
        items: [
          {
            id: 'd1111111',
            deliveryDate: seoulDay(),
            status: 'approved',
            totalValue: 42000,
            paidValue: null,
            remainingValue: null,
            lines: [
              { productName: 'Olives', deliveredQuantity: 12, unitPrice: 3500, lineValue: 42000 },
            ],
          },
        ],
      });
    if (path === '/members' && req.method() === 'GET')
      return json({
        items: [
          member('own', 'Shokhzod Test', { role: 'admin', owner: true, worksShifts: false }),
          member('mal', 'Malika', { manager: true, startAnywhere: true }),
          member('bek', 'Bekzod'),
          member('ali', 'Ali', { role: 'admin', worksShifts: false }),
        ],
      });
    if (req.method() === 'PATCH' && path.startsWith('/members/')) {
      patches.push({ path, body: req.postDataJSON() });
      return json({});
    }
    return route.fallback();
  });
  return { asked, patches };
}

const refused = (asked: string[]) => asked.filter((p) => ADMIN_ONLY.some((r) => r.test(p)));

for (const theme of THEMES)
  test(`a Manager's Today and Shifts (${theme})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme, role: 'manager' });
    const { asked } = await mockWork(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app');
    await expect(page.getByTestId('punch-card')).toBeVisible();
    await expect(page.getByTestId('punch-pause')).toBeVisible();
    await expect(page.getByText('Your orders this week')).toBeVisible();
    await expect(page.getByText('You owe suppliers')).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/today-${theme}.png` });
    await page.goto('/app/shifts');
    await expect(page.getByTestId('punch-card')).toBeVisible();
    await expect(page.getByTestId('now-in')).toContainText('Malika');
    await expect(page.getByTestId('shift-calendar')).toContainText('Malika');
    await page.screenshot({ path: `${SHOTS}/shifts-${theme}.png` });
    await page.getByTestId('shifts-week').click();
    await page.getByRole('button', { name: /Malika/ }).click();
    await expect(page.getByTestId('week-editor')).toBeVisible();
    await page.getByTestId('shifts-hours').click();
    await expect(page.getByTestId('hours')).toContainText('84 h 00');
    await page.goto('/app/more');
    await expect(page.getByRole('link', { name: 'Handheld checkout' }).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/more-${theme}.png` });
    expect(refused(asked)).toEqual([]);
  });

test('a Manager opens every page of the menu without asking for admin data', async ({ page }) => {
  test.setTimeout(60_000);
  await mockStore(page, { role: 'manager' });
  const { asked } = await mockWork(page);
  await page.setViewportSize({ width: 360, height: 640 });
  for (const path of [
    '/app/distributors',
    '/app/distributors/sup-1',
    '/app/distributors/sup-1?tab=finance',
    '/app/distributors/sup-1?tab=documents',
    '/app/distributors/sup-1/settings',
    '/app/scan',
    '/app/inventory',
    '/app/order',
    '/app/truck',
    '/app/invoices',
    '/app/suppliers',
    '/app/products',
    '/app/tasks',
    '/app/manuals',
    '/app/organization',
    '/app/settings',
    '/app/checkout',
    '/app/checkout?tab=payments&sub=coupons',
    '/app/checkout?tab=clients&sub=clients',
    '/app/checkout?tab=setup',
  ]) {
    await page.goto(path);
    await expect(page.locator('nav.tabbar'), path).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(refused(asked), path).toEqual([]);
  }
  // Pages that stay with admins send a Manager back to Today.
  for (const path of ['payments', 'expenses', 'reports', 'transfer-history', 'staff', 'ai-keys']) {
    await page.goto(`/app/${path}`);
    await expect(page, path).toHaveURL(/\/app$/);
  }
});

test('a Manager sees invoices without what is paid or owed', async ({ page }) => {
  await mockStore(page, { role: 'manager' });
  await mockWork(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/distributors/sup-1?tab=finance');
  // Finance is not there; the link opens Invoices.
  await expect(page.getByRole('tab', { name: 'Finance' })).toHaveCount(0);
  const row = page.getByTestId('invoice-row');
  await expect(row).toContainText('Delivered');
  await row.click();
  await expect(page.getByTestId('invoice')).toContainText('₩42,000');
  await expect(page.getByTestId('invoice')).not.toContainText('Balance due');
  await expect(page.getByTestId('invoice')).not.toContainText('Paid');
});

test('a Manager runs the checkout without refunds, the bank account or coupon offers', async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  await mockStore(page, { role: 'manager' });
  await mockWork(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/checkout');
  for (const tab of ['today', 'payments', 'clients', 'setup'])
    await expect(page.getByTestId(`co-tab-${tab}`)).toBeVisible();
  await expect(page.getByTestId('checkout-not-ready')).toHaveCount(0);
  await expect(page.getByTestId('co-need-refunds')).toHaveCount(0);
  await page.getByTestId('co-tab-setup').click();
  await expect(page.getByTestId('co-sub-menu')).toBeVisible();
  await expect(page.getByTestId('co-sub-account')).toHaveCount(0);
  await expect(page.getByTestId('co-sub-offers')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/checkout-setup.png` });
  await page.getByTestId('co-tab-clients').click();
  await expect(page.getByTestId('co-sub-refunds')).toHaveCount(0);
  await page.getByText('Aziza').click();
  await expect(page.getByTestId('client-points-balance')).toHaveText('40');
  await expect(page.getByTestId('points-use')).toHaveCount(0);
  await expect(page.getByText('Change coupon balance')).toHaveCount(0);
});

for (const theme of THEMES)
  test(`an admin picks Admin, Manager or Staff for each person (${theme})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme, role: 'admin' });
    const { patches } = await mockWork(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app');
    // Admins log no hours.
    await expect(page.getByText('You owe suppliers')).toBeVisible();
    await expect(page.getByTestId('punch-card')).toHaveCount(0);
    await page.goto('/app/staff');
    await expect(page.getByTestId('role-Malika')).toHaveValue('manager');
    await expect(page.getByTestId('role-guide')).toBeVisible();
    await page.getByTestId('role-guide').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: `${SHOTS}/people-${theme}.png` });
    // Managers start anywhere unless switched off; staff only when switched on; admins log no hours.
    await expect(page.getByTestId('anywhere-Malika')).toBeChecked();
    await expect(page.getByTestId('anywhere-Bekzod')).not.toBeChecked();
    await expect(page.getByTestId('anywhere-Ali')).toHaveCount(0);
    await page.getByTestId('anywhere-Bekzod').click();
    await expect.poll(() => patches.length).toBe(1);
    expect(patches.pop()).toEqual({ path: '/members/bek', body: { startAnywhere: true } });
    await page.getByTestId('role-Bekzod').selectOption('manager');
    await expect.poll(() => patches.length).toBe(1);
    await page.getByTestId('role-Ali').selectOption('manager');
    await expect.poll(() => patches.length).toBe(2);
    await page.getByTestId('role-Malika').selectOption('employee');
    await expect.poll(() => patches.length).toBe(3);
    expect(patches).toEqual([
      { path: '/members/bek', body: { role: 'employee', manager: true } },
      { path: '/members/ali', body: { role: 'employee', manager: true } },
      { path: '/members/mal', body: { role: 'employee', manager: false } },
    ]);
  });
