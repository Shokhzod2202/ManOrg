import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, THEMES, type Theme } from './mock-api';

/**
 * Decided 2026-12-17 (owner): Order from the Scan screen. Every supplier selling the scanned item
 * shows with its name and price; the item goes on that supplier's truck, or into a placed order
 * for them as a change request with the whole new list.
 */
const DOCS = join(process.cwd(), '..', '..', 'docs', 'scan-order');
mkdirSync(DOCS, { recursive: true });

const OFFERS = [
  {
    supplier: { id: 'sup-food', name: 'Food Link', logoUrl: null },
    product: {
      id: 'fl-olives',
      name: 'Lindsay ripe olives 170g',
      sellUnit: 'box',
      caseQuantity: 12,
      available: true,
      imageUrl: null,
    },
    yourPrice: 2800,
    regularPrice: 3100,
    sale: { salePrice: 2800, until: '2026-12-24' },
    onTruck: 0,
    openOrders: [
      {
        id: 'order-1',
        deliveryDate: '2026-12-18',
        version: 1,
        quantity: 12,
        lines: [
          { productId: 'fl-olives', quantity: 12 },
          { productId: 'fl-rice', quantity: 4 },
        ],
      },
    ],
  },
  {
    supplier: { id: 'sup-olive', name: 'Olive House', logoUrl: null },
    product: {
      id: 'oh-olives',
      name: 'Olives (Lindsay)',
      sellUnit: 'item',
      caseQuantity: null,
      available: true,
      imageUrl: null,
    },
    yourPrice: 3000,
    regularPrice: 3000,
    sale: null,
    onTruck: 4,
    openOrders: [],
  },
];

type Write = { method: string; path: string; body: unknown };

async function openOlives(page: Page, theme: Theme, writes: Write[]) {
  await mockStore(page, { theme });
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/api/v1/market/barcodes/**', (route) =>
    route.fulfill(
      json({
        unitsPerScan: 1,
        needsCount: false,
        scale: null,
        product: {
          id: 'p-olives',
          name: 'LindSay Olives',
          productCode: null,
          halalStatus: 'halal',
        },
      }),
    ),
  );
  await page.route('**/api/v1/market/stock?*', (route) =>
    route.fulfill(json({ items: [], nextCursor: null })),
  );
  await page.route('**/api/v1/market/products/p-olives/offers', (route) =>
    route.fulfill(json({ product: { id: 'p-olives', name: 'LindSay Olives' }, items: OFFERS })),
  );
  await page.route('**/api/v1/market/order-drafts', (route) =>
    route.fulfill(
      json({
        items: [
          {
            id: 'draft-1',
            supplier: { id: 'sup-olive', name: 'Olive House' },
            lines: [
              { productId: 'oh-olives', quantity: 4, name: 'Olives (Lindsay)', unitPrice: 3000 },
              { productId: 'oh-capers', quantity: 2, name: 'Capers', unitPrice: 2500 },
            ],
            lineCount: 2,
            estimatedTotal: 17000,
            deliveryDate: null,
            updatedAt: '2026-12-17T01:00:00Z',
          },
        ],
      }),
    ),
  );
  await page.route('**/api/v1/market/order-drafts/*', async (route) => {
    writes.push({ method: 'PUT', path: 'draft', body: route.request().postDataJSON() });
    await route.fulfill(json({ draft: { id: 'draft-1' } }));
  });
  await page.route('**/api/v1/orders/order-1/change-requests', async (route) => {
    writes.push({ method: 'POST', path: 'change', body: route.request().postDataJSON() });
    await route.fulfill(
      json({
        id: 'cr-1',
        items: [
          {
            id: 'i1',
            productId: 'fl-olives',
            productName: 'Lindsay ripe olives 170g',
            fromQuantity: 12,
            toQuantity: 24,
            kind: 'increase',
            status: 'pending',
            needsAdmin: false,
            decidedAt: null,
          },
        ],
        createdAt: '2026-12-17T01:00:00Z',
      }),
    );
  });
  await page.goto('/app/scan');
  await page.getByLabel('Barcode').fill('0053800325002');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(
    page.getByTestId('scan-result').getByRole('heading', { name: 'LindSay Olives' }),
  ).toBeVisible();
}

for (const theme of THEMES) {
  test(`Order lists each supplier and adds to the truck or a placed order (${theme})`, async ({
    page,
  }) => {
    const writes: Write[] = [];
    await openOlives(page, theme, writes);
    // The four stock actions stay as they were; Order comes under them.
    for (const m of ['receive', 'count', 'waste', 'sale'])
      await expect(page.getByTestId(`scan-move-${m}`)).toBeVisible();
    if (theme === 'modern') {
      await page.getByTestId('scan-order-open').scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(DOCS, `${theme}-scan-card.png`), scale: 'css' });
    }
    await page.getByTestId('scan-order-open').click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const offers = page.getByTestId('scan-offer');
    await expect(offers).toHaveCount(2);
    await expect(offers.nth(0).getByTestId('scan-offer-supplier')).toHaveText('Food Link');
    await expect(offers.nth(0).getByTestId('scan-offer-price')).toHaveText(/2,800/);
    await expect(offers.nth(1).getByTestId('scan-offer-supplier')).toHaveText('Olive House');
    await expect(offers.nth(1).getByTestId('scan-offer-on-truck')).toHaveText('On the truck: 4');
    // A box product steps in whole boxes.
    await expect(offers.nth(0).getByTestId('scan-offer-qty')).toHaveText('1 box · 12');

    const panel = await dialog.boundingBox();
    const bar = await page.locator('nav.tabbar').boundingBox();
    expect(panel && bar && panel.y + panel.height).toBeLessThanOrEqual(bar.y + 1);
    await page.screenshot({ path: join(DOCS, `${theme}-order-sheet.png`), scale: 'css' });

    // Add to truck merges into that supplier's saved order and keeps its other lines.
    await offers.nth(1).getByRole('button', { name: 'Increase quantity' }).click();
    await offers.nth(1).getByTestId('scan-offer-truck').click();
    await expect(offers.nth(1).getByTestId('scan-offer-done')).toContainText(
      'Added 2 to the truck for Olive House.',
    );
    expect(writes[0]).toEqual({
      method: 'PUT',
      path: 'draft',
      body: {
        lines: [
          { productId: 'oh-olives', quantity: 6, name: 'Olives (Lindsay)', unitPrice: 3000 },
          { productId: 'oh-capers', quantity: 2, name: 'Capers', unitPrice: 2500 },
        ],
      },
    });

    // Add to the placed order sends the whole new list as a change request.
    await offers.nth(0).getByTestId('scan-offer-order').click();
    await expect(offers.nth(0).getByTestId('scan-offer-done')).toContainText('Sent to Food Link');
    expect(writes[1]).toEqual({
      method: 'POST',
      path: 'change',
      body: {
        lines: [
          { productId: 'fl-olives', quantity: 24 },
          { productId: 'fl-rice', quantity: 4 },
        ],
      },
    });
    if (theme === 'modern')
      await page.screenshot({ path: join(DOCS, `${theme}-added.png`), scale: 'css' });

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
}

test('the Order sheet fits a small phone (360x640)', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openOlives(page, 'modern', []);
  await expect(page.getByTestId('scan-order-open')).toBeVisible();
  await page.getByTestId('scan-order-open').click();
  const dialog = page.getByRole('dialog');
  await expect(page.getByTestId('scan-offer')).toHaveCount(2);
  const panel = await dialog.boundingBox();
  const bar = await page.locator('nav.tabbar').boundingBox();
  expect(panel && bar && panel.y + panel.height).toBeLessThanOrEqual(bar.y + 1);
  expect(panel && panel.x + panel.width).toBeLessThanOrEqual(360);
  await page.screenshot({ path: join(DOCS, 'modern-order-sheet-360.png'), scale: 'css' });
});

// Decided 2026-12-18 (owner): the amount is typed, not only stepped.
test('the amount can be typed: items, or whole boxes for a box product', async ({ page }) => {
  const writes: Write[] = [];
  await openOlives(page, 'modern', writes);
  await page.getByTestId('scan-order-open').click();
  const offers = page.getByTestId('scan-offer');
  await expect(offers).toHaveCount(2);

  // Items: type 23, the total follows, and 23 go on the truck (4 already there, so 27).
  const items = offers.nth(1).getByTestId('scan-offer-qty-input');
  await items.fill('23');
  await expect(offers.nth(1)).toContainText('₩69,000');
  await offers.nth(1).getByTestId('scan-offer-truck').click();
  await expect(offers.nth(1).getByTestId('scan-offer-done')).toContainText(
    'Added 23 to the truck for Olive House.',
  );
  expect(writes[0]).toMatchObject({
    method: 'PUT',
    path: 'draft',
    body: { lines: [{ productId: 'oh-olives', quantity: 27 }, { productId: 'oh-capers' }] },
  });

  // Boxes: the box count is typed; letters are dropped; empty keeps Add closed.
  const boxes = offers.nth(0).getByTestId('scan-offer-qty-input');
  await boxes.fill('3');
  await expect(offers.nth(0).getByTestId('scan-offer-qty')).toHaveText('3 boxes · 36');
  await boxes.fill('');
  await expect(offers.nth(0).getByTestId('scan-offer-truck')).toBeDisabled();
  await expect(offers.nth(0).getByTestId('scan-offer-qty')).toHaveText('Type how many boxes.');
  await boxes.pressSequentially('2a');
  await expect(boxes).toHaveValue('2');
  await expect(offers.nth(0).getByTestId('scan-offer-qty')).toHaveText('2 boxes · 24');
  // − and + still step from what was typed.
  await offers.nth(0).getByRole('button', { name: 'Increase quantity' }).click();
  await expect(boxes).toHaveValue('3');
  // Left empty, it goes back to 1 when the field is left.
  await boxes.fill('');
  await boxes.blur();
  await expect(boxes).toHaveValue('1');
  await page.screenshot({ path: join(DOCS, 'modern-typed-amount.png'), scale: 'css' });
});

test('no supplier sells it: the sheet says so', async ({ page }) => {
  await openOlives(page, 'modern', []);
  await page.route('**/api/v1/market/products/p-olives/offers', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ product: { id: 'p-olives', name: 'LindSay Olives' }, items: [] }),
    }),
  );
  await page.getByTestId('scan-order-open').click();
  await expect(page.getByTestId('scan-order-empty')).toContainText('No supplier sells this item');
});
