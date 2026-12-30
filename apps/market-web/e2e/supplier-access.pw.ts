import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/** Decided 2026-12-29 (owner, issue 167): the real supplier gets access to a Manual one's page. */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-access');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);

async function mockStoreSide(page: Page, mergedInto: { id: string; name: string } | null = null) {
  const calls: { path: string; body: unknown }[] = [];
  let access: object | null = null;
  let merged = mergedInto;
  await page.route('**/api/v1/market/custom-suppliers/own-1', (route) =>
    json(route, {
      id: 'own-1',
      name: 'Global Service',
      logoUrl: null,
      phone: null,
      note: null,
      archived: merged !== null,
      mergedInto: merged,
      autoStockIn: false,
      public: false,
      itemCount: 0,
      version: 1,
      categories: [],
      items: [],
    }),
  );
  await page.route('**/api/v1/market/suppliers', (route) =>
    json(route, {
      items: [
        { organization: { id: 'd-1', name: 'Global Service Co.', type: 'distributor' } },
        { organization: { id: 'b-1', name: 'Corner Bakery', type: 'provider' } },
      ],
    }),
  );
  await page.route('**/api/v1/market/directory?**', (route) =>
    json(route, {
      items: [
        { id: 'd-1', name: 'Global Service Co.' },
        { id: 'd-2', name: 'KB Halal Trading' },
      ],
      nextCursor: null,
    }),
  );
  await page.route('**/api/v1/market/custom-suppliers/own-1/access**', (route) => {
    const r = route.request();
    if (r.method() === 'POST') {
      const end = r.url().endsWith('/end');
      const body = end ? null : (r.postDataJSON() as { organizationId: string });
      calls.push({ path: new URL(r.url()).pathname.replace(/^.*own-1/, ''), body });
      merged = null;
      access = end
        ? null
        : {
            id: 'a-1',
            status: 'offered',
            organization: { id: body!.organizationId, name: 'Global Service Co.' },
          };
    }
    return json(route, { access });
  });
  return {
    calls,
    accept: () => {
      access = { ...access, status: 'active' };
    },
  };
}

for (const [theme, width, height] of LOOKS)
  test(`a store gives access (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    const s = await mockStoreSide(page);
    page.on('dialog', (d) => void d.accept());
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1');
    const card = page.getByTestId('supplier-access');
    await card.getByTestId('access-open').click();
    // The connected supplier comes first and once; a bakery is not offered.
    await expect(card.getByTestId('access-account')).toHaveCount(2);
    await expect(card.getByTestId('access-account').first()).toContainText('Connected');
    await card.getByTestId('access-account').first().click();
    await expect(card).toContainText('They never see your note, files, payments or tax invoices.');
    await noSideScroll(page);
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `${SHOTS}/store-${theme}-${width}.png` });
    // Nothing was sent before the last button.
    expect(s.calls).toEqual([]);
    await card.getByTestId('access-give').click();
    await expect(card).toContainText('Waiting for Global Service Co. to accept');
    s.accept();
    await page.reload();
    await expect(card).toContainText('Everything you had is still here.');
    await card.getByTestId('access-take-back').click();
    await expect(card.getByTestId('access-open')).toBeVisible();
    expect(s.calls).toEqual([
      { path: '/access', body: { organizationId: 'd-1' } },
      { path: '/access/end', body: null },
    ]);
  });

test('a supplier moved the old way comes back with access', async ({ page }) => {
  await mockStore(page);
  const s = await mockStoreSide(page, { id: 'd-1', name: 'Global Service Co.' });
  await page.goto('/app/suppliers/own/own-1');
  await page.getByTestId('access-bring-back').click();
  await expect(page.getByTestId('supplier-access')).toContainText('Waiting for Global Service Co.');
  await expect(page.getByText('Now on Haydar Store as')).toHaveCount(0);
  expect(s.calls).toEqual([{ path: '/access', body: { organizationId: 'd-1' } }]);
});

test('a Manager does not see it', async ({ page }) => {
  await mockStore(page, { role: 'manager' });
  await mockStoreSide(page);
  await page.goto('/app/suppliers/own/own-1');
  await expect(page.getByRole('heading', { name: 'Items you buy here' })).toBeVisible();
  await expect(page.getByTestId('supplier-access')).toHaveCount(0);
});

interface Own {
  id: string;
  name: string;
  price: number | null;
}
async function mockSupplierSide(page: Page) {
  const patches: { body: unknown; version: string | undefined }[] = [];
  let status = 'offered';
  const item = {
    id: 'i-1',
    name: 'Basmati rice 5 kg',
    barcode: '8801234567890',
    imageUrl: null,
    thumbnailUrl: null,
    unit: 'box',
    unitsPerBox: 6,
    price: 72000 as number | null,
    piecePrice: null,
    pricePerPiece: 12000,
    alsoByPiece: false,
    archived: false,
    version: 1,
    product: null as Own | null,
    linkedBy: null as string | null,
    suggestion: null as Own | null,
  };
  const head = () => ({
    id: 'a-1',
    status,
    store: { id: 's-1', name: 'Shohona Halal Mart' },
    supplierName: 'Haydar Wholesale',
    archived: false,
    itemCount: 2,
    openOrders: 1,
    offeredAt: '2026-12-29T00:00:00Z',
  });
  await page.route('**/api/v1/market/shared-lists', (route) => json(route, { items: [head()] }));
  await page.route('**/api/v1/market/shared-lists/a-1**', (route) => {
    const r = route.request();
    if (r.method() === 'PATCH') {
      const body = r.postDataJSON() as { price?: number };
      patches.push({ body, version: r.headers()['if-match'] });
      Object.assign(item, body, { version: item.version + 1 });
      return json(route, { id: item.id, name: item.name, price: item.price, version: 2 });
    }
    if (r.url().endsWith('/decide')) {
      status = (r.postDataJSON() as { accept: boolean }).accept ? 'active' : 'declined';
      return json(route, { id: 'a-1', status });
    }
    if (r.url().endsWith('/end')) return json(route, { id: 'a-1', status: 'ended' });
    return json(route, {
      ...head(),
      items: [
        item,
        {
          ...item,
          id: 'i-2',
          name: 'Halal chicken 1 kg, frozen, whole legs without skin',
          barcode: null,
          unit: 'piece',
          unitsPerBox: 1,
          price: null,
          pricePerPiece: null,
        },
      ],
      orders: [
        {
          id: 'o-2',
          number: 2,
          pickupOn: '2027-01-04',
          placedAt: '2026-12-29T00:00:00Z',
          status: 'placed',
          lineCount: 3,
          total: 216000,
          sharePath: '/o/token-2',
        },
        {
          id: 'o-1',
          number: 1,
          pickupOn: '2026-12-28',
          placedAt: '2026-12-27T00:00:00Z',
          status: 'received',
          lineCount: 5,
          total: 480000,
          sharePath: null,
        },
      ],
    });
  });
  return patches;
}

for (const [theme, width, height] of LOOKS)
  test(`the supplier accepts and changes a price (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme, orgType: 'distributor' });
    const patches = await mockSupplierSide(page);
    page.on('dialog', (d) => void d.accept());
    await page.setViewportSize({ width, height });
    await page.goto('/app/customers');
    await page.getByTestId('shared-lists').getByRole('link').click();
    await expect(page.getByTestId('shared-offer')).toBeVisible();
    // Before accepting, items and orders are for reading only.
    await expect(page.getByTestId('shared-item').getByRole('spinbutton')).toHaveCount(0);
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}/offer-${theme}-${width}.png` });
    await page.getByTestId('shared-accept').click();
    await expect(page.getByTestId('shared-offer')).toHaveCount(0);

    const first = page.getByTestId('shared-item').first();
    await expect(first.getByTestId('shared-item-save')).toHaveCount(0);
    await first.getByLabel('Price per box').fill('75000');
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}/items-${theme}-${width}.png` });
    await first.getByTestId('shared-item-save').click();
    await expect(first.getByTestId('shared-item-save')).toHaveCount(0);
    await expect(first.getByLabel('Price per box')).toHaveValue('75000');
    expect(patches.map((p) => p.body)).toEqual([{ price: 75000 }]);
    expect(patches[0]?.version).toContain('1');

    await page.getByRole('tab', { name: /Orders/ }).click();
    await expect(page.getByTestId('shared-order').first()).toHaveAttribute('href', /o\/token-2$/);
    await noSideScroll(page);
    await page.getByTestId('shared-stop').click();
    await expect(page).toHaveURL(/\/app\/customers$/);
  });

for (const [theme, width, height] of LOOKS)
  test(`the supplier checks what has no barcode (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme, orgType: 'distributor' });
    const sent: string[] = [];
    const own = {
      rice: { id: 'p-1', name: 'Rice, Basmati, 5 kg', price: 12500 },
      tea: { id: 'p-2', name: 'Black tea 100 g', price: 3000 },
      dates: { id: 'p-3', name: 'Dates 1 kg', price: null },
    };
    const line = (id: string, name: string, more: object = {}) => ({
      id,
      name,
      barcode: null,
      imageUrl: null,
      thumbnailUrl: null,
      unit: 'box',
      unitsPerBox: 6,
      price: 72000,
      piecePrice: null,
      pricePerPiece: 12000,
      alsoByPiece: false,
      archived: false,
      version: 1,
      product: null as Own | null,
      linkedBy: null as string | null,
      suggestion: null as Own | null,
      ...more,
    });
    const items = [
      line('i-1', 'Basmati rice 5 kg', { product: own.rice, linkedBy: 'barcode' }),
      line('i-2', 'Tea black 100g', { suggestion: own.tea }),
      line('i-3', 'Saudi dates'),
    ];
    await page.route('**/api/v1/market/products?**', (route) =>
      json(route, { items: [own.dates], nextCursor: null }),
    );
    await page.route('**/api/v1/market/shared-lists/a-1**', (route) => {
      const q = route.request();
      const id = /items\/(i-\d)\/product$/.exec(q.url())?.[1];
      const item = items.find((i) => i.id === id);
      if (item) {
        const { productId } = q.postDataJSON() as { productId: string | null };
        sent.push(`${id} ${productId}`);
        item.product = Object.values(own).find((o) => o.id === productId) ?? null;
        item.suggestion = null;
        return json(route, { itemId: id, productId });
      }
      return json(route, {
        id: 'a-1',
        status: 'active',
        store: { id: 's-1', name: 'Shohona Halal Mart' },
        supplierName: 'Haydar Wholesale',
        archived: false,
        itemCount: 3,
        openOrders: 0,
        offeredAt: '2026-12-29T00:00:00Z',
        items,
        orders: [],
      });
    });
    await page.setViewportSize({ width, height });
    await page.goto('/app/customers/shared/a-1');
    const matches = page.getByTestId('shared-matches');
    const cards = page.getByTestId('shared-item');
    await expect(matches).toContainText('1 of 3 are linked to your products');

    // The supplier's own price is offered; nothing changes before Save.
    await cards.first().getByTestId('shared-own-price').click();
    await expect(cards.first().getByLabel('Price per box')).toHaveValue('75000');
    await expect(cards.first().getByTestId('shared-item-save')).toBeVisible();

    await page.getByTestId('shared-to-check').click();
    await expect(cards).toHaveCount(2);
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}/match-${theme}-${width}.png` });
    await cards.first().getByRole('button', { name: 'Same item' }).click();
    await expect(cards).toHaveCount(1);
    await cards.first().getByRole('button', { name: 'Link', exact: true }).click();
    await page.getByTestId('shared-own-product').click();
    // The last one is checked, so every item shows again.
    await expect(cards).toHaveCount(3);
    await expect(page.getByTestId('shared-to-check')).toHaveCount(0);
    expect(sent).toEqual(['i-2 p-2', 'i-3 p-3']);
  });
