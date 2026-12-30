import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/** Decided 2026-12-29 (owner, issue 167): the store's own reminders, in a supplier's settings. */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-reminders');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function mock(page: Page) {
  let r = {
    version: 0,
    time: '09:00',
    order: { on: false, weekdays: [] as number[] },
    pay: { on: false, day: 25 },
    taxInvoice: { on: false, day: 5 },
    usualWeekday: 1 as number | null,
  };
  const saved: Record<string, unknown>[] = [];
  await page.route('**/api/v1/market/custom-suppliers/own-1', (route) =>
    json(route, {
      id: 'own-1',
      name: 'Global Service',
      logoUrl: null,
      phone: null,
      note: null,
      archived: false,
      mergedInto: null,
      autoStockIn: false,
      public: false,
      itemCount: 0,
      version: 1,
      categories: [],
      items: [],
    }),
  );
  await page.route('**/api/v1/market/supplier-reminders/**', (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as typeof r;
      saved.push({ path: new URL(route.request().url()).pathname, ...body });
      r = { ...body, version: r.version + 1, usualWeekday: 1 };
    }
    return json(route, r);
  });
  return saved;
}

for (const [theme, width, height] of [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[])
  test(`reminders of a Manual supplier (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    const saved = await mock(page);
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1');
    const card = page.getByTestId('supplier-reminders');
    await expect(card).toBeVisible();
    // Nothing is on, so there is nothing to save.
    await expect(page.getByTestId('reminders-save')).toHaveCount(0);

    // Switched on, it starts on the day the store usually orders, and says so.
    await card.getByRole('switch', { name: 'Remind me to order' }).click();
    await expect(card.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'true');
    await expect(card).toContainText('Starts on the day you usually order');
    await card.getByRole('button', { name: 'Thu' }).click();
    await card.getByRole('switch', { name: 'Remind me to pay' }).click();
    await card.getByRole('switch', { name: 'Ask for the tax invoice' }).click();
    await card.getByTestId('remind-tax').getByRole('combobox').selectOption('10');
    for (const d of await card.locator('.week-days .chip').all()) {
      const box = (await d.boundingBox())!;
      expect(box.x + box.width).toBeLessThan(width);
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    await card.screenshot({
      path: resolve(SHOTS, `card-${theme}-${width}.png`),
      style: '.tabbar, header { visibility: hidden }',
    });
    await page.getByTestId('reminders-save').click();
    await expect(card.getByText('Saved')).toBeVisible();
    expect(saved).toEqual([
      expect.objectContaining({
        path: '/api/v1/market/supplier-reminders/manual/own-1',
        version: 0,
        time: '09:00',
        order: { on: true, weekdays: [1, 4] },
        pay: { on: true, day: 25 },
        taxInvoice: { on: true, day: 10 },
      }),
    ]);
    // No day left: it cannot be saved like that.
    await card.getByRole('button', { name: 'Mon' }).click();
    await card.getByRole('button', { name: 'Thu' }).click();
    await expect(page.getByTestId('reminders-save')).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });

test('a connected supplier has them too', async ({ page }) => {
  await mockStore(page);
  const saved = await mock(page);
  await page.route('**/api/v1/market/suppliers', (route) =>
    json(route, {
      items: [
        {
          status: 'approved',
          organization: { id: 'sup-1', name: 'Haydar Wholesale', type: 'distributor' },
        },
      ],
    }),
  );
  await page.goto('/app/distributors/sup-1/settings');
  const card = page.getByTestId('supplier-reminders');
  await card.getByRole('switch', { name: 'Remind me to pay' }).click();
  await page.getByTestId('reminders-save').click();
  await expect(card.getByText('Saved')).toBeVisible();
  expect(saved[0]).toMatchObject({
    path: '/api/v1/market/supplier-reminders/connected/sup-1',
    order: { on: false },
    pay: { on: true, day: 25 },
  });
});

test('a Manager sees the settings without reminders, which are about money', async ({ page }) => {
  await mockStore(page, { role: 'manager' });
  await mock(page);
  await page.goto('/app/suppliers/own/own-1');
  await expect(page.getByRole('button', { name: 'Edit details' })).toBeVisible();
  await expect(page.getByTestId('supplier-reminders')).toHaveCount(0);
});

test('a reminder opens where the work is done', async ({ page }) => {
  await mockStore(page);
  await mock(page);
  const about = { supplierKind: 'manual', supplierId: 'own-1', supplierName: 'Global Service' };
  await page.route('**/api/v1/notifications**', (route) =>
    json(route, {
      unread: 3,
      nextCursor: null,
      items: [
        { type: 'order.reminder', payload: about },
        { type: 'payment.own_reminder', payload: { ...about, due: 350_000 } },
        { type: 'payment.tax_invoice_missing', payload: { ...about, month: '2026-11' } },
      ].map((n, i) => ({
        ...n,
        id: `n-${i}`,
        organizationId: 'org-e2e',
        readAt: null,
        createdAt: '2026-12-29T00:00:00Z',
      })),
    }),
  );
  await page.goto('/app/notifications');
  for (const text of [
    'Reminder: order from Global Service today.',
    'Reminder: you owe Global Service ₩350,000.',
    'No tax invoice from Global Service for 2026-11 yet.',
  ])
    await expect(page.getByText(text).first()).toBeVisible();
  await page.getByText('Reminder: you owe').first().click();
  await page.waitForURL('**/app/suppliers/own/own-1/order?tab=finance');
});
