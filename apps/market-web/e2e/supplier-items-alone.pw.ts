import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-30 (owner, issue 209): a Manual supplier's items stand apart from the store's
 * products, and what the POS has not got is flagged where it is ordered and received.
 */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-items-alone');
const WARNING = 'This product isn’t registered in the POS (UP Solution)';
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const item = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  productId: null,
  stockStatus: 'not_in_pos',
  name,
  supplierName: name,
  productCode: null,
  barcode: null,
  imageKey: null,
  imageUrl: null,
  thumbnailUrl: null,
  unit: 'box',
  unitsPerBox: 12,
  price: 24000,
  piecePrice: null,
  pricePerPiece: 2000,
  alsoByPiece: false,
  starred: false,
  categoryId: null,
  archived: false,
  version: 1,
  ...over,
});
const line = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id: `l-${id}`,
  itemId: id,
  productId: null,
  stockStatus: 'not_in_pos',
  name,
  productName: name,
  barcode: null,
  imageUrl: null,
  unit: 'box',
  unitsPerBox: 12,
  quantity: 2,
  price: 24000,
  supplierQuantity: null,
  outOfStock: false,
  supplierPrice: null,
  finalQuantity: 2,
  pieces: 24,
  unitPrice: 24000,
  amount: 48000,
  receivedPieces: null,
  ...over,
});

async function mock(page: Page) {
  const s = { sent: [] as { method: string; path: string; body: unknown }[] };
  const items = [
    item('kefir', 'Кефир 1 л', { barcode: '4600000000012', productCode: 'GS-201' }),
    item('rice', 'Basmati rice', {
      productId: 'p-rice',
      supplierName: 'РИС 5 кг',
      stockStatus: 'registered',
      barcode: '8800000000019',
    }),
  ];
  const supplier = {
    id: 'own-1',
    name: 'Global Service',
    logoUrl: null,
    phone: null,
    note: null,
    archived: false,
    mergedInto: null,
    autoStockIn: false,
    public: false,
    itemCount: 2,
    version: 1,
    posName: 'UP Solution',
    categories: [],
    items,
  };
  const settings = {
    expiryAlertDays: [7],
    nearExpiryDays: null,
    autoReceiveDeliveries: false,
    posName: 'UP Solution' as string | null,
  };
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const method = req.method();
    const url = new URL(req.url());
    const path = decodeURIComponent(url.pathname.replace(/^.*\/api\/v1/, ''));
    const body = method === 'GET' ? null : req.postDataJSON();
    const at = '/market/custom-suppliers/own-1';
    if (method !== 'GET' && path.startsWith('/market/')) s.sent.push({ method, path, body });
    if (path === at) return json(route, supplier);
    if (path === `${at}/usual`)
      return json(route, { date: '2026-12-30', basedOn: 0, sameWeekday: false, items: [] });
    if (path === `${at}/items` && method === 'POST') {
      const b = body as { supplierName: string; barcodes?: { barcode: string }[] };
      items.push(
        item(`i-${items.length}`, b.supplierName, {
          barcode: b.barcodes?.[0]?.barcode ?? null,
          price: null,
          pricePerPiece: null,
        }),
      );
      return json(route, items.at(-1), 201);
    }
    if (path.startsWith(`${at}/items/`)) return json(route, items[0]);
    if (path === '/market/products' && url.searchParams.get('q'))
      return json(route, {
        items: url.searchParams.get('q')!.startsWith('ke')
          ? [{ id: 'p-kefir', name: 'Kefir', imageUrl: null }]
          : [],
      });
    if (path === '/market/barcodes/4600000000012')
      return json(route, { error: { code: 'NOT_FOUND', message: 'Barcode not found.' } }, 404);
    if (path === '/market/barcodes/4600000000012/offers')
      return json(route, {
        name: 'Кефир 1 л',
        manual: [
          {
            supplier: { id: 'own-1', name: 'Global Service', logoUrl: null },
            itemId: 'kefir',
            unit: 'box',
            unitsPerBox: 12,
            price: 24000,
            pricePerPiece: 2000,
            alsoByPiece: false,
            onTruck: 0,
            onTruckUnit: 'box',
            openOrders: [],
          },
        ],
      });
    if (path === '/market/custom-supplier-orders/o-1')
      return json(route, {
        id: 'o-1',
        supplierId: 'own-1',
        supplierName: 'Global Service',
        supplierPhone: null,
        number: 7,
        pickupOn: '2026-12-31',
        note: null,
        status: 'placed',
        placedAt: '2026-12-30T01:00:00Z',
        total: 96000,
        owed: null,
        unpricedLines: 0,
        sharePath: '/o/x',
        supplierUpdatedAt: null,
        supplierNote: null,
        receivedAt: null,
        version: 1,
        posName: 'UP Solution',
        store: { name: 'Halal Mart', phone: null, address: null },
        lines: [
          line('kefir', 'Кефир 1 л', { barcode: '4600000000012' }),
          line('rice', 'РИС 5 кг', {
            productId: 'p-rice',
            stockStatus: 'registered',
            productName: 'Basmati rice',
          }),
        ],
      });
    if (path === '/market/stock/settings') {
      if (method === 'PUT') Object.assign(settings, body);
      return json(route, settings);
    }
    if (path === '/market/stock/unregistered')
      return json(route, {
        posName: settings.posName,
        days: 60,
        items: [
          {
            name: 'Кефир 1 л',
            barcode: '4600000000012',
            status: 'not_in_pos',
            seen: [
              {
                kind: 'manual_order',
                id: 'o-1',
                number: 7,
                supplier: { id: 'own-1', name: 'Global Service' },
                date: '2026-12-31',
              },
              {
                kind: 'manual_order',
                id: 'o-0',
                number: 4,
                supplier: { id: 'own-1', name: 'Global Service' },
                date: '2026-12-24',
              },
            ],
          },
          {
            name: 'Dates 1 kg',
            barcode: null,
            status: 'not_in_pos',
            seen: [
              {
                kind: 'delivery',
                id: 'd-1',
                number: null,
                supplier: { id: 'dist-1', name: 'Wholesale' },
                date: '2026-12-29',
              },
            ],
          },
        ],
      });
    if (path === '/market/order-drafts') return json(route, { items: [] });
    if (path.startsWith('/market/order-drafts/')) return json(route, {});
    return route.fallback();
  });
  return s;
}

/** The page scrolls inside the shell, so that is what must not be wider than the phone. */
const noSideScroll = (page: Page) =>
  expect
    .poll(() =>
      page.getByTestId('shell-scroller').evaluate((el) => el.scrollWidth - el.clientWidth),
    )
    .toBeLessThanOrEqual(0);

for (const [theme, width, height] of [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[])
  test(`supplier items and the POS warning (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    const s = await mock(page);
    await page.setViewportSize({ width, height });
    const shot = (name: string) =>
      page.screenshot({ path: `${SHOTS}/${name}-${theme}-${width}.png` });

    // The supplier's list: something the store does not sell goes on it, and nowhere else.
    await page.goto('/app/suppliers/own/own-1');
    await page.getByPlaceholder('Name or barcode').first().fill('Морс клюквенный');
    await page.getByTestId('own-item-open').click();
    const form = page.getByTestId('own-item-form');
    await expect(form.getByLabel('Name, as Global Service calls it')).toHaveValue(
      'Морс клюквенный',
    );
    await form.getByLabel('Barcode (optional)').fill('4600000000029');
    await noSideScroll(page);
    await form.scrollIntoViewIfNeeded();
    await shot('add');
    await form.getByRole('button', { name: 'Add to the list' }).click();
    await expect(page.getByText('Added Морс клюквенный.')).toBeVisible();
    expect(s.sent).toEqual([
      {
        method: 'POST',
        path: '/market/custom-suppliers/own-1/items',
        body: { supplierName: 'Морс клюквенный', barcodes: [{ barcode: '4600000000029' }] },
      },
    ]);

    // One item is linked by hand to a product.
    const link = page.getByTestId('item-link').first();
    await link.locator('summary').click();
    await link.getByPlaceholder('Name or barcode').fill('kef');
    await expect(link.getByRole('button', { name: 'Link to Kefir' })).toBeVisible();
    await noSideScroll(page);
    await link.scrollIntoViewIfNeeded();
    await shot('link');
    await link.getByRole('button', { name: 'Link to Kefir' }).click();
    await expect
      .poll(() => s.sent.at(-1))
      .toEqual({
        method: 'PATCH',
        path: '/market/custom-suppliers/own-1/items/kefir',
        body: { productId: 'p-kefir' },
      });

    // Ordering: flagged in the review, only where it is true.
    await page.goto('/app/suppliers/own/own-1/order');
    await page.getByRole('button', { name: 'More Кефир 1 л' }).click();
    await page.getByRole('button', { name: 'More РИС 5 кг' }).click();
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review-line')).toHaveCount(2);
    await expect(page.getByTestId('review').getByText(WARNING)).toHaveCount(1);
    await expect(page.getByTestId('order-and-generate')).toBeInViewport();
    await shot('review');

    // Receiving: the item is counted, with no expiry date, for it adds no stock.
    await page.goto('/app/suppliers/own/own-1/orders/o-1');
    await expect(page.getByTestId('pos-badge')).toHaveCount(1);
    await page.getByRole('button', { name: 'Take into stock' }).click();
    const kefir = page.getByTestId('receive-Кефир 1 л');
    await expect(kefir.getByText(WARNING)).toBeVisible();
    await expect(kefir.getByLabel('Expires on')).toHaveCount(0);
    await expect(page.getByTestId('receive-РИС 5 кг').getByLabel('Expires on')).toBeVisible();
    await noSideScroll(page);
    await kefir.scrollIntoViewIfNeeded();
    await shot('receive');

    // Stock: the list, from a button that is there only while something is on it.
    await page.goto('/app/inventory');
    await expect(page.getByTestId('unregistered-open')).toHaveText('Not in UP Solution2');
    await noSideScroll(page);
    await page.getByTestId('unregistered-open').scrollIntoViewIfNeeded();
    await shot('stock');
    await page.getByTestId('unregistered-open').click();
    await expect(page.getByTestId('unregistered-item')).toHaveCount(2);
    await expect(page.getByRole('link', { name: /Global Service · order #7/ })).toHaveAttribute(
      'href',
      /\/app\/suppliers\/own\/own-1\/orders\/o-1$/,
    );
    await noSideScroll(page);
    await shot('list');

    // Without a POS name nothing is flagged as missing from it.
    await page.goto('/app/inventory');
    const pos = page.getByTestId('pos-name');
    await pos.getByRole('textbox').fill('');
    await pos.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('unregistered-open')).toHaveCount(0);
  });

test('a scanned barcode only a supplier’s list has can be ordered', async ({ page }) => {
  await mockStore(page, { theme: 'modern' });
  await mock(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/app/scan');
  await page.getByLabel('Barcode').fill('4600000000012');
  await page.getByRole('button', { name: 'Find' }).click();
  const listed = page.getByTestId('scan-listed');
  await expect(listed).toContainText('On a supplier’s list: Кефир 1 л');
  await listed.getByRole('button', { name: 'Order' }).click();
  await expect(page.getByTestId('scan-offer-supplier')).toHaveText('Global Service');
  await noSideScroll(page);
  await page.screenshot({ path: `${SHOTS}/scan-modern-360.png` });
});

test('with a POS, a delivery leaves out what the POS has not got', async ({ page }) => {
  await mockStore(page, { theme: 'modern' });
  const s = await mock(page);
  const day = '2026-12-29';
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/market/suppliers')
      return json(route, {
        items: [
          {
            status: 'approved',
            organization: { id: 'dist-1', name: 'Wholesale', address: null, phone: null },
          },
        ],
      });
    if (/change-requests/.test(path)) return json(route, { items: [] });
    if (path === '/orders') return json(route, { items: [] });
    if (path === '/finance/deliveries')
      return json(route, {
        items: [
          {
            id: 'd-1',
            deliveryDate: day,
            status: 'confirmed',
            totalValue: 41000,
            paidValue: 0,
            remainingValue: 41000,
            lines: [
              {
                productName: 'Dates 1 kg',
                deliveredQuantity: 3,
                unitPrice: 7000,
                lineValue: 21000,
              },
              { productName: 'Rice', deliveredQuantity: 2, unitPrice: 10000, lineValue: 20000 },
            ],
          },
        ],
      });
    if (path === '/deliveries')
      return json(route, {
        items: [
          {
            id: 'd-1',
            provider: { id: 'dist-1', name: 'Wholesale' },
            contractor: { id: 'org', name: 'Halal Mart' },
            deliveryDate: day,
            status: 'confirmed',
            lines: [],
          },
        ],
      });
    if (path === '/market/stock/receive-delivery/d-1' && req.method() === 'GET')
      return json(route, {
        received: false,
        autoStockIn: { on: false, received: false, corrected: false },
        canCreate: false,
        posName: 'UP Solution',
        takeOut: null,
        lines: [
          {
            supplierProductId: 'sp-dates',
            productName: 'Dates 1 kg',
            deliveredQuantity: 3,
            barcodes: ['6281000000014'],
            match: null,
            stockStatus: 'not_in_pos',
          },
          {
            supplierProductId: 'sp-rice',
            productName: 'Rice',
            deliveredQuantity: 2,
            barcodes: ['8800000000019'],
            match: { id: 'p-rice', name: 'Basmati rice', by: 'barcode' },
            stockStatus: 'registered',
          },
        ],
      });
    return route.fallback();
  });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/app/invoices');
  await page.getByTestId('invoice-row').click();
  await page.getByRole('button', { name: 'Take into stock' }).click();
  const receive = page.getByTestId('receive');
  await expect(receive.getByText(WARNING)).toHaveCount(1);
  await expect(page.getByTestId('receive-item-Dates 1 kg')).toHaveValue('skip');
  await expect(page.getByTestId('receive-left-out')).toBeVisible();
  await noSideScroll(page);
  await receive.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/delivery-modern-360.png` });
  await receive.getByRole('button', { name: 'Add to stock' }).click();
  await expect
    .poll(() => s.sent.at(-1)?.body)
    .toEqual({
      lines: [
        { supplierProductId: 'sp-dates', quantity: 0 },
        { supplierProductId: 'sp-rice', quantity: 2 },
      ],
    });
});
