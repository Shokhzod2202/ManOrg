import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, type Theme } from './mock-api';

/** Roadmap "Pre-order and pickup": the store answers what clients ordered ahead. */
const SHOTS = resolve(process.cwd(), '../../docs/pickup-orders');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];

async function open(page: Page, theme: Theme, role: 'admin' | 'employee' = 'admin') {
  const order = (id: string, status: string, hour: string, name: string, note: string | null) => ({
    id,
    status,
    pickupAt: `2026-12-30T${hour}:00Z`,
    note,
    total: 21500,
    declineReason: null as string | null,
    answeredAt: null,
    createdAt: '2026-12-30T01:00:00Z',
    client: { userId: 'u1', name },
    lines: [
      { id: 'l1', productId: 'p1', name: 'Basmati rice 5 kg', quantity: 1, unitPrice: 15500 },
      { id: 'l2', productId: 'p2', name: 'Bread', quantity: 2, unitPrice: 3000 },
    ],
  });
  const orders = [
    order('o1', 'placed', '04:30', 'Malika Yusupova', 'Please slice the bread'),
    order('o2', 'ready', '05:00', 'Jasur Aliev', null),
  ];
  let enabled = true;
  await mockStore(page, { theme, role });
  await page.route('**/api/v1/checkout/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1\/checkout/, '');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    const isOpen = (o: { status: string }) => o.status === 'placed' || o.status === 'ready';
    if (path === '/summary')
      return json({
        waiting: 0,
        notChecked: 0,
        ready: true,
        refundRequests: 0,
        unreadMessages: 0,
        pickupOrders: orders.filter((o) => o.status === 'placed').length,
        pickup: enabled,
      });
    if (path === '/pickup-orders/switch') {
      enabled = (route.request().postDataJSON() as { enabled: boolean }).enabled;
      return json({ enabled });
    }
    if (path === '/pickup-orders')
      return json({
        enabled,
        orders: orders.filter((o) => isOpen(o) === (url.searchParams.get('filter') === 'open')),
      });
    const answered = /^\/pickup-orders\/(\w+)\/answer$/.exec(path);
    if (answered) {
      const o = orders.find((x) => x.id === answered[1])!;
      const b = route.request().postDataJSON() as { status: string; reason?: string };
      o.status = b.status;
      o.declineReason = b.reason ?? null;
      return json({ order: o });
    }
    return json({
      items: [],
      purchases: [],
      couponOrders: [],
      notChecked: { purchases: [], couponOrders: [] },
      open: { toGlance: 0, onHold: 0 },
    });
  });
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`orders for pickup (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, theme);
    await page.goto('/app/checkout');
    await page.getByTestId('co-need-pickups').click();
    const cards = page.getByTestId('pickup-order');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText('Please slice the bread');
    await cards.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(SHOTS, `store-${theme}-${width}.png`) });
    await cards.first().getByTestId('pickup-next').click();
    await expect(cards.first().getByTestId('pickup-next')).toHaveText('Handed over');
    await cards.last().getByTestId('pickup-decline').click();
    await cards.last().getByTestId('pickup-reason').fill('Sold out');
    await cards.last().getByRole('button', { name: 'Decline' }).click();
    await expect(cards).toHaveCount(1);
    await page.getByTestId('pickup-done').click();
    await expect(cards.first()).toContainText('Sold out');
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test('staff answer orders, and only an admin turns pickup on or off', async ({ page }) => {
  await open(page, 'modern', 'employee');
  await page.goto('/app/checkout?tab=payments&sub=pickup');
  await expect(page.getByTestId('pickup-switch')).toBeDisabled();
  await expect(page.getByTestId('pickup-next').first()).toBeEnabled();
});
