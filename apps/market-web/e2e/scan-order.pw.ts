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

/**
 * Decided 2026-12-27 (owner): a Manual supplier with the item on its list was missing from Order.
 * It shows with the others, its item goes on the truck, and the truck opens that supplier's order.
 */
test.describe('Manual suppliers', () => {
  const MANUAL_DOCS = join(process.cwd(), '..', '..', 'docs', 'scan-order-manual');
  mkdirSync(MANUAL_DOCS, { recursive: true });
  const line = { itemId: 'kb-rice', quantity: 3, unit: 'piece' };
  const KB = {
    supplier: { id: 'own-1', name: 'KB Halal', logoUrl: null },
    itemId: 'kb-olives',
    unit: 'piece',
    unitsPerBox: 1,
    price: null,
    pricePerPiece: null,
    alsoByPiece: false,
    onTruck: 0,
    onTruckUnit: 'piece',
    openOrders: [
      {
        id: 'mo-7',
        number: 7,
        pickupOn: '2026-12-29',
        version: 2,
        quantity: 0,
        unit: 'piece',
        lines: [line],
      },
    ],
  };
  const BOXED = {
    supplier: { id: 'own-2', name: 'Box House', logoUrl: null },
    itemId: 'bh-olives',
    unit: 'box',
    unitsPerBox: 10,
    price: 25000,
    pricePerPiece: 2500,
    alsoByPiece: false,
    onTruck: 0,
    onTruckUnit: 'box',
    openOrders: [],
  };
  const ITEMS = [
    { id: 'kb-olives', name: 'LindSay Olives', price: null },
    { id: 'kb-rice', name: 'Basmati rice 5 kg', price: 52000 },
  ].map((i) => ({
    ...i,
    barcode: null,
    imageUrl: null,
    unit: 'piece',
    unitsPerBox: 1,
    pricePerPiece: i.price,
    alsoByPiece: false,
    archived: false,
  }));

  type Line = { productId: string; quantity: number; name: string; unitPrice: number | null };
  type Sent = { method: string; path: string; ifMatch?: string; body: unknown };

  /** The Scan card with these offers, and a truck that remembers what is saved on it. */
  async function openWith(page: Page, theme: Theme, offers: { items: object[]; manual: object[] }) {
    await openOlives(page, theme, []);
    const sent: Sent[] = [];
    let truck: Line[] = [];
    const draft = () => ({
      id: 'draft-kb',
      supplier: { id: 'own-1', name: 'KB Halal', manual: true },
      lines: truck,
      lineCount: truck.length,
      estimatedTotal: 0,
      deliveryDate: null,
      updatedAt: '2026-12-27T01:00:00Z',
    });
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
      const reply = (body: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });
      if (path === '/market/products/p-olives/offers')
        return reply({ product: { id: 'p-olives', name: 'LindSay Olives' }, ...offers });
      if (path === '/market/order-drafts') return reply({ items: truck.length ? [draft()] : [] });
      if (path === '/market/custom-suppliers/own-1')
        return reply({ id: 'own-1', name: 'KB Halal', archived: false, items: ITEMS });
      if (req.method() === 'GET') return route.fallback();
      sent.push({
        method: req.method(),
        path,
        ifMatch: req.headers()['if-match'],
        body: req.postDataJSON(),
      });
      if (path === '/market/order-drafts/own-1') {
        truck = (req.postDataJSON() as { lines: Line[] }).lines;
        return reply({ draft: truck.length ? draft() : null });
      }
      if (path === '/market/order-drafts/draft-kb/discard') {
        truck = [];
        return reply({ ok: true });
      }
      if (path === '/market/custom-suppliers/own-1/orders')
        return reply({ id: 'mo-8', number: 8, status: 'placed', sharePath: null, lines: [] });
      if (path === '/market/custom-supplier-orders/mo-7') return reply({ id: 'mo-7' });
      return route.fallback();
    });
    await page.getByTestId('scan-order-open').click();
    return sent;
  }

  for (const theme of THEMES) {
    test(`shows with the others and goes on the truck (${theme})`, async ({ page }) => {
      const sent = await openWith(page, theme, { items: [OFFERS[1]!], manual: [KB, BOXED] });
      const offers = page.getByTestId('scan-offer');
      await expect(offers).toHaveCount(3);
      // Cheapest per piece first: 2,500 in the box, 3,000, then no price.
      await expect(offers.getByTestId('scan-offer-supplier')).toHaveText([
        'Box House',
        'Olive House',
        'KB Halal',
      ]);
      await expect(offers.nth(0)).toContainText('Manual supplier · Box of 10 · ₩2,500 a piece');
      await expect(offers.nth(0).getByTestId('scan-offer-qty')).toHaveText('1 box · 10');
      await expect(offers.nth(2)).toContainText('Manual supplier · By the piece');

      await offers.nth(2).getByTestId('scan-offer-qty-input').fill('5');
      await page.screenshot({ path: join(MANUAL_DOCS, `${theme}-order-sheet.png`), scale: 'css' });
      await offers.nth(2).getByTestId('scan-offer-truck').click();
      await expect(offers.nth(2).getByTestId('scan-offer-done')).toContainText(
        'Added 5 to the truck for KB Halal.',
      );
      expect(sent).toEqual([
        {
          method: 'PUT',
          path: '/market/order-drafts/own-1',
          ifMatch: undefined,
          body: {
            lines: [
              {
                productId: 'kb-olives',
                quantity: 5,
                name: 'LindSay Olives',
                unitPrice: null,
                unit: 'piece',
              },
            ],
          },
        },
      ]);
    });
  }

  test('adds to its placed order at once, keeping the other lines', async ({ page }) => {
    const sent = await openWith(page, 'modern', { items: [], manual: [KB] });
    await page.getByTestId('scan-offer-qty-input').fill('4');
    await page.getByTestId('scan-offer-order').click();
    await expect(page.getByTestId('scan-offer-done')).toContainText(
      'Added 4 to order #7 for KB Halal.',
    );
    expect(sent).toEqual([
      {
        method: 'PATCH',
        path: '/market/custom-supplier-orders/mo-7',
        ifMatch: '"2"',
        body: { lines: [line, { itemId: 'kb-olives', quantity: 4, unit: 'piece' }] },
      },
    ]);
  });

  test('an item sold both ways is added by the box or the piece (issue 163)', async ({ page }) => {
    const both = {
      ...KB,
      unit: 'box',
      unitsPerBox: 12,
      price: 19200,
      pricePerPiece: 1700,
      alsoByPiece: true,
      onTruckUnit: 'box',
      openOrders: [
        {
          ...KB.openOrders[0]!,
          quantity: 2,
          unit: 'box',
          lines: [line, { itemId: 'kb-olives', quantity: 2, unit: 'box' }],
        },
      ],
    };
    const sent = await openWith(page, 'modern', { items: [], manual: [both] });
    const card = page.getByTestId('scan-offer');
    await expect(card.getByTestId('scan-offer-price')).toHaveText('₩19,200');
    await expect(card).toContainText('2 boxes · 24');
    await card.getByRole('button', { name: 'Piece', exact: true }).click();
    // One box became its 12 pieces, at the price of a piece.
    await expect(card.getByTestId('scan-offer-qty-input')).toHaveValue('12');
    await expect(card.getByTestId('scan-offer-price')).toHaveText('₩1,700');
    await card.getByTestId('scan-offer-qty-input').fill('5');
    await page.screenshot({ path: join(MANUAL_DOCS, 'modern-by-piece.png'), scale: 'css' });
    await card.getByTestId('scan-offer-truck').click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]!.body).toEqual({
      lines: [
        {
          productId: 'kb-olives',
          quantity: 5,
          name: 'LindSay Olives',
          unitPrice: 1700,
          unit: 'piece',
        },
      ],
    });
    // Two boxes on the order and five pieces more are 29 pieces; the other line stays as it was.
    await card.getByTestId('scan-offer-order').click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]!.body).toEqual({
      lines: [line, { itemId: 'kb-olives', quantity: 29, unit: 'piece' }],
    });
  });

  test('from the truck to a placed order', async ({ page }) => {
    const sent = await openWith(page, 'modern', { items: [], manual: [KB] });
    await page.getByTestId('scan-offer-qty-input').fill('5');
    await page.getByTestId('scan-offer-truck').click();
    await page.getByRole('link', { name: 'Open the truck' }).click();
    await expect(page.getByTestId('draft')).toContainText('KB Halal');
    // No price yet, so no ₩0.
    await expect(page.getByTestId('draft')).not.toContainText('₩');
    await page.screenshot({ path: join(MANUAL_DOCS, 'modern-truck.png'), scale: 'css' });

    // Continue: the order opens filled in; a change made there stays on the truck.
    await page.getByTestId('continue').click();
    await expect(page.getByLabel('Quantity of LindSay Olives')).toHaveValue('5');
    await page.getByLabel('More Basmati rice 5 kg').click();
    await page.locator('nav.tabbar').getByRole('link', { name: 'Today' }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toMatchObject({
      method: 'PUT',
      path: '/market/order-drafts/own-1',
      body: {
        lines: [
          { productId: 'kb-olives', quantity: 5 },
          { productId: 'kb-rice', quantity: 1, unitPrice: 52000 },
        ],
      },
    });

    // Place order opens the review; placing takes it off the truck.
    await page.getByTestId('truck').click();
    await page.getByTestId('checkout').click();
    await expect(page.getByTestId('review-line')).toHaveCount(2);
    await page.screenshot({ path: join(MANUAL_DOCS, 'modern-review.png'), scale: 'css' });
    await page.getByTestId('order-and-generate').click();
    await expect(page.getByText('Order placed. Send this link to KB Halal.')).toBeVisible();
    await expect.poll(() => sent.length).toBe(4);
    expect(sent[2]).toMatchObject({
      method: 'POST',
      path: '/market/custom-suppliers/own-1/orders',
      body: {
        lines: [
          { itemId: 'kb-olives', quantity: 5 },
          { itemId: 'kb-rice', quantity: 1 },
        ],
      },
    });
    expect(sent[3]).toMatchObject({
      path: '/market/order-drafts/draft-kb/discard',
      body: { reason: 'placed' },
    });
    // Leaving afterwards saves nothing again.
    await page.getByRole('link', { name: 'See invoice' }).click();
    await page.waitForURL(/orders\/mo-8/);
    expect(sent).toHaveLength(4);
  });
});
