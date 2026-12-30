import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-22 (owner): a store turns a connected supplier into a Manual supplier from the
 * end of its page, and lands on the new Manual supplier with its items.
 */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-to-manual');
const ORG = {
  id: 'sup-1',
  name: 'Assory Group',
  type: 'distributor',
  typeLabel: 'Distributor',
  phone: null,
  address: null,
  logoUrl: null,
};
const item = (id: string, name: string, unit: string, unitsPerBox: number, price: number) => ({
  id,
  name,
  barcode: null,
  imageUrl: null,
  unit,
  unitsPerBox,
  price,
  archived: false,
});
const OWN = {
  id: 'own-9',
  name: 'Assory Group',
  phone: '010-0000-0000',
  note: null,
  archived: false,
  mergedInto: null,
  autoStockIn: false,
  version: 1,
  items: [
    item('i1', 'Basmati rice 5 kg', 'box', 4, 80000),
    item('i2', 'Oil 1 L', 'piece', 1, 5000),
  ],
};
const PAST = { linkId: 'link-1', organization: ORG, disconnectedAt: '2026-12-22T05:00:00.000Z' };

async function mock(page: Page, connected: boolean, posts: string[]) {
  const json = (route: { fulfill: (o: object) => Promise<void> }, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  let gone = !connected;
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    if (route.request().method() === 'POST' && path.endsWith('/to-manual')) {
      posts.push(path);
      gone = true;
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ customSupplierId: 'own-9', name: 'Assory Group', items: 2 }),
      });
    }
    if (path === '/market/custom-suppliers/own-9') return json(route, OWN);
    if (path.startsWith('/market/custom-suppliers/own-9/'))
      return json(route, { items: [], available: false, botUsername: 'x' });
    if (path === '/market/suppliers')
      return json(route, {
        items: gone
          ? []
          : [
              {
                linkId: 'link-1',
                status: 'approved',
                organization: ORG,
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
        nextCursor: null,
      });
    if (path === '/market/suppliers/disconnected')
      return json(route, { items: gone ? [PAST] : [] });
    if (path.endsWith('/catalog')) return json(route, { items: [], promotions: [] });
    if (path === '/market/custom-suppliers') return json(route, { items: [] });
    if (path === '/market/directory') return json(route, { items: [], nextCursor: null });
    if (path === '/market/chats') return json(route, { items: [] });
    if (path === '/orders' || path.startsWith('/finance/deliveries') || path === '/payments')
      return json(route, { items: [], nextCursor: null });
    return route.fallback();
  });
}

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`turn a connected supplier into a Manual supplier (${theme})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    const posts: string[] = [];
    await mockStore(page, { theme });
    await mock(page, true, posts);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/distributors/sup-1/settings');
    await expect(page.getByRole('heading', { name: 'Assory Group', level: 1 })).toBeVisible();
    await page.getByTestId('supplier-to-manual').click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toContainText('Make Assory Group a Manual supplier?');
    await page.screenshot({ path: resolve(SHOTS, `confirm-${theme}.png`) });
    await dialog.getByRole('button', { name: 'Make Manual supplier' }).click();
    await expect(page).toHaveURL(/\/app\/suppliers\/own\/own-9\?copied=2/);
    expect(posts).toEqual(['/market/suppliers/sup-1/to-manual']);
    await expect(page.getByTestId('made-manual')).toContainText('2 items came along');
    await expect(page.getByText('Basmati rice 5 kg')).toBeVisible();
    await page.screenshot({ path: resolve(SHOTS, `made-${theme}.png`) });
    await expect(page.locator('nav.tabbar')).toBeVisible();
  });
}
