import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

const DIR = join(__dirname, '../../../docs/near-expiry');

const LOTS = {
  windowDays: 7,
  items: [
    {
      lotId: 'lot-old',
      product: { id: 'p-yogurt', name: 'Yogurt' },
      location: { name: 'Fridge' },
      quantity: 2,
      expiresOn: '2026-12-10',
      daysLeft: -5,
      expired: true,
    },
    {
      lotId: 'lot-milk',
      product: { id: 'p-milk', name: 'Milk 1 L' },
      location: { name: 'Main' },
      quantity: 3,
      expiresOn: '2026-12-18',
      daysLeft: 3,
      expired: false,
      price: 3000,
      sale: null,
      markdown: {
        leftOver: 2,
        percent: 30,
        salePrice: 2100,
        until: '2026-12-18',
        belowCost: true,
      },
    },
  ],
  nextCursor: null,
};

const fixes: { path: string; body: unknown }[] = [];

async function openNearExpiry(page: Page, theme: Theme) {
  await mockStore(page, { theme });
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  const stock = {
    items: [
      { productId: 'p-milk', name: 'Milk 1 L', onHand: 30, needsCount: false, lots: [] },
      { productId: 'p-yogurt', name: 'Yogurt', onHand: 2, needsCount: false, lots: [] },
    ],
    nextCursor: null,
  };
  await page.route('**/api/v1/market/stock**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/market/stock/expiring')) return route.fulfill(json(LOTS));
    if (path.endsWith('/market/stock/settings')) {
      return route.fulfill(
        json({ expiryAlertDays: [7, 3, 1], autoReceiveDeliveries: false, nearExpiryDays: null }),
      );
    }
    if (path.endsWith('/market/stock/out')) return route.fulfill(json({ recorded: 1 }));
    if (path.endsWith('/expiry')) {
      fixes.push({ path, body: route.request().postDataJSON() });
      return route.fulfill(json({ ...LOTS.items[0], expiresOn: '2027-12-10', expired: false }));
    }
    if (path.endsWith('/market/stock')) return route.fulfill(json(stock));
    return route.fallback();
  });
  await page.goto('/app/inventory?view=expiring');
  await expect(page.getByTestId('near-expiry')).toBeVisible();
  await expect(page.getByText('Expired · -5')).toBeVisible();
  await expect(page.getByText('3 days left')).toBeVisible();
}

for (const theme of ['modern', 'night'] as const) {
  test(`near expiry list and write-off confirm (${theme})`, async ({ page }) => {
    mkdirSync(DIR, { recursive: true });
    await openNearExpiry(page, theme);
    await page.screenshot({ path: join(DIR, `${theme}-list.png`) });
    await page.getByTestId('write-off-lot-milk').click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog.getByTestId('confirm-line')).toHaveText('Write off: removes 3 → 27');
    await expect(dialog).toContainText('Milk 1 L');
    await expect(dialog).toContainText('Batch expires');
    await page.screenshot({ path: join(DIR, `${theme}-confirm.png`) });
    const yes = await page.getByTestId('confirm-yes').boundingBox();
    expect(yes).toBeTruthy();
    expect(yes!.y + yes!.height).toBeLessThanOrEqual(844);
  });
}

// Decided 2026-12-19 (owner): a batch logged with a wrong expiry date can be fixed in place.
for (const [w, h] of [
  [360, 640],
  [390, 844],
] as const) {
  test(`fix a batch expiry date at ${w}x${h}`, async ({ page }) => {
    fixes.length = 0;
    await page.setViewportSize({ width: w, height: h });
    await openNearExpiry(page, 'modern');
    // Write off keeps its place; Fix date sits after it.
    await expect(page.getByTestId('write-off-lot-old')).toBeVisible();
    await page.getByTestId('fix-expiry-lot-old').click();
    const form = page.getByTestId('fix-expiry-form-lot-old');
    await expect(page.getByTestId('fix-expiry-date-lot-old')).toHaveValue('2026-12-10');
    await expect(page.getByTestId('fix-expiry-save-lot-old')).toBeDisabled();
    await page.getByTestId('fix-expiry-date-lot-old').fill('2027-12-10');
    await expect(form).toContainText('→');
    await form.scrollIntoViewIfNeeded();
    if (w === 390) {
      mkdirSync(DIR, { recursive: true });
      await page.screenshot({ path: join(DIR, 'fix-date.png') });
    }
    const save = await page.getByTestId('fix-expiry-save-lot-old').boundingBox();
    expect(save!.x + save!.width).toBeLessThanOrEqual(w);
    await page.getByTestId('fix-expiry-save-lot-old').click();
    await expect(form).toBeHidden();
    expect(fixes).toHaveLength(1);
    expect(fixes[0].path).toContain('/market/stock/lots/lot-old/expiry');
    expect(fixes[0].body).toMatchObject({ expiresOn: '2027-12-10', was: '2026-12-10' });
  });
}

// Decided 2026-12-30 (owner): a batch that would not sell in time suggests a price cut. It is only
// put on sale by the person, who can change the price first.
for (const [w, h, theme] of [
  [360, 640, 'modern'],
  [390, 844, 'classic'],
  [390, 844, 'warm'],
  [390, 844, 'night'],
] as const) {
  test(`suggested price cut at ${w}x${h} (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openNearExpiry(page, theme);
    const sales: { path: string; body: unknown }[] = [];
    await page.route('**/api/v1/market/products/*/sale', (route) => {
      sales.push({
        path: new URL(route.request().url()).pathname,
        body: route.request().postDataJSON(),
      });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    // Nothing is suggested for the expired batch.
    await expect(page.getByTestId('price-cut-lot-old')).toHaveCount(0);
    const hint = page.getByTestId('price-cut-lot-milk');
    await expect(hint).toContainText('₩2,100 (−30%)');
    mkdirSync(DIR, { recursive: true });
    await hint.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `price-cut-${theme}-${w}.png`) });
    await page.getByTestId('price-cut-open-lot-milk').click();
    const form = page.getByTestId('price-cut-form-lot-milk');
    const price = page.getByTestId('price-cut-price-lot-milk');
    const save = page.getByTestId('price-cut-save-lot-milk');
    await expect(price).toHaveValue('2100');
    await expect(form).toContainText('Less than you paid for it');
    await form.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `price-cut-form-${theme}-${w}.png`) });
    await price.fill('3000');
    await expect(save).toBeDisabled();
    await price.fill('2500');
    await save.click();
    await expect(form).toBeHidden();
    expect(sales).toEqual([
      {
        path: expect.stringContaining('/market/products/p-milk/sale'),
        body: { salePrice: 2500, until: '2026-12-18' },
      },
    ]);
  });
}
