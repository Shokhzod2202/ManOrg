import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 167): a tap on any supplier opens ordering; the gear at the top
 * opens its settings; a Manual supplier has an Invoices tab like a connected one.
 */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-order-first');
const day = (offset: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    new Date(Date.now() + offset * 86_400_000),
  );
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const item = (id: string, name: string, price: number) => ({
  id,
  productId: `p-${id}`,
  name,
  supplierName: null,
  productCode: null,
  barcode: null,
  imageKey: null,
  imageUrl: null,
  thumbnailUrl: null,
  unit: 'box',
  unitsPerBox: 4,
  price,
  piecePrice: null,
  pricePerPiece: price / 4,
  alsoByPiece: false,
  archived: false,
  version: 1,
});
const manual = (over: object = {}) => ({
  id: 'own-1',
  name: 'Global Service',
  logoUrl: null,
  phone: '010-0000-0000',
  note: null,
  archived: false,
  mergedInto: null,
  autoStockIn: false,
  public: false,
  itemCount: 2,
  version: 1,
  categories: [],
  items: [item('i1', 'Basmati rice 5 kg', 74000), item('i2', 'Sunflower oil 1 L', 30000)],
  ...over,
});
const order = (number: number, status: string, offset: number, total: number) => ({
  id: `o-${number}`,
  number,
  status,
  pickupOn: day(offset),
  lineCount: 2,
  total,
  supplierUpdatedAt: null,
});
const CONNECTED = {
  linkId: 'link-1',
  status: 'approved',
  organization: {
    id: 'sup-1',
    name: 'Seoul Foods',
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
};

async function mock(page: Page, own: object = manual()) {
  const saved: string[] = [];
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    if (route.request().method() === 'PUT') saved.push(path);
    if (path === '/market/suppliers') return json(route, { items: [CONNECTED] });
    if (path === '/market/suppliers/disconnected') return json(route, { items: [] });
    if (path === '/market/custom-suppliers') return json(route, { items: [own] });
    if (path === '/market/custom-suppliers/own-1') return json(route, own);
    if (path === '/market/custom-suppliers/own-1/orders')
      return json(route, {
        items: [
          order(42, 'placed', 1, 282000),
          order(41, 'received', -7, 458000),
          order(12, 'received', -200, 99000),
        ],
      });
    if (path.startsWith('/market/custom-suppliers/own-1/')) return json(route, { items: [] });
    if (path === '/market/order-drafts') return json(route, { items: [] });
    if (path.endsWith('/catalog')) return json(route, { items: [], promotions: [] });
    if (path === '/market/chats') return json(route, { items: [] });
    if (path === '/orders' || path.startsWith('/finance/deliveries') || path === '/payments')
      return json(route, { items: [], nextCursor: null });
    return route.fallback();
  });
  return saved;
}

for (const [theme, width, height] of [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[]) {
  test(`a Manual supplier opens on ordering, its settings behind the gear (${theme}, ${width})`, async ({
    page,
  }) => {
    mkdirSync(SHOTS, { recursive: true });
    const shot = (name: string) =>
      page.screenshot({ path: resolve(SHOTS, `${name}-${theme}-${width}.png`) });
    await mockStore(page, { theme });
    await mock(page);
    await page.setViewportSize({ width, height });
    await page.goto('/app/distributors');
    await page.getByTestId('manual-supplier').click();
    await expect(page).toHaveURL(/\/app\/suppliers\/own\/own-1\/order$/);
    await expect(page.getByRole('heading', { name: 'Global Service', level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'More Basmati rice 5 kg' }).click();
    await expect(page.getByTestId('review-open')).toBeVisible();
    await expect(page.locator('nav.tabbar .on, nav.tabbar [aria-current=page]')).toContainText(
      'Suppliers',
    );
    await shot('order');

    // Invoices: what is still open first, the old one only when asked for.
    await page.getByRole('tab', { name: 'Invoices' }).click();
    const rows = page.getByTestId('own-order');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Order #42');
    await expect(page.getByTestId('review-open')).toHaveCount(0);
    await shot('invoices');
    await page.getByRole('tab', { name: 'A year' }).click();
    await expect(rows).toHaveCount(3);

    // What was picked is still there.
    await page.getByRole('tab', { name: 'Order', exact: true }).click();
    await expect(page.getByTestId('review-open')).toContainText('74,000');

    const gear = page.getByTestId('supplier-settings');
    const box = (await gear.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await gear.click();
    await expect(page).toHaveURL(/\/app\/suppliers\/own\/own-1$/);
    await expect(page.getByRole('button', { name: 'Edit details' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Archive supplier' })).toBeVisible();
    await shot('settings');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await page.getByTestId('own-invoices').click();
    await expect(rows.first()).toContainText('Order #42');
  });

  test(`a connected supplier has the same gear (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    await mock(page);
    await page.setViewportSize({ width, height });
    await page.goto('/app/distributors');
    await page.getByTestId('distributor').click();
    await expect(page.getByRole('tab', { name: 'Order', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('disconnect-supplier')).toHaveCount(0);
    await page.screenshot({ path: resolve(SHOTS, `connected-${theme}-${width}.png`) });
    await page.getByTestId('supplier-settings').click();
    await expect(page.getByTestId('disconnect-supplier')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Standing orders' })).toBeVisible();
    await page.screenshot({ path: resolve(SHOTS, `connected-settings-${theme}-${width}.png`) });
  });
}

test('a changed order stays on the truck when the gear is tapped', async ({ page }) => {
  await mockStore(page);
  const saved = await mock(page);
  await page.goto('/app/suppliers/own/own-1/order');
  await page.getByRole('button', { name: 'More Basmati rice 5 kg' }).click();
  await page.getByTestId('supplier-settings').click();
  await expect.poll(() => saved).toContain('/market/order-drafts/own-1');
});

test('a supplier without items points to its settings, an archived one takes no order', async ({
  page,
}) => {
  await mockStore(page);
  await mock(page, manual({ items: [], itemCount: 0 }));
  await page.goto('/app/suppliers/own/own-1/order');
  await page.getByTestId('add-items').click();
  await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible();

  await mock(page, manual({ archived: true }));
  await page.goto('/app/suppliers/own/own-1/order');
  await expect(page.getByTestId('supplier-closed')).toContainText('archived');
  await expect(page.getByRole('button', { name: 'More Basmati rice 5 kg' })).toHaveCount(0);
});
