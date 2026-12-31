import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-22 (owner): a store makes a Manual supplier public; another store finds it under
 * Find suppliers and adds its own copy. Decided 2026-12-29 (owner): every public supplier shows
 * there without searching, sorted by products and then by stores.
 */
const SHOTS = resolve(process.cwd(), '../../docs/public-suppliers');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const item = (id: string, name: string) => ({
  id,
  productId: `p-${id}`,
  name,
  barcode: null,
  imageUrl: null,
  unit: 'box',
  unitsPerBox: 4,
  price: null,
  archived: false,
});
const listed = (id: string, name: string, itemCount: number, storeCount: number) => ({
  id,
  name,
  type: 'distributor',
  typeLabel: 'Distributor',
  address: 'Ansan',
  description: null,
  logoUrl: null,
  itemCount,
  storeCount,
});
const own = (id: string, isPublic: boolean, version: number) => ({
  id,
  name: 'KB Halal',
  phone: '010-1234-5678',
  note: null,
  archived: false,
  mergedInto: null,
  autoStockIn: false,
  public: isPublic,
  itemCount: 2,
  version,
  items: [item('i1', 'Basmati rice 5 kg'), item('i2', 'Sunflower oil 1 L')],
});

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`make a Manual supplier public (${theme})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    let isPublic = false;
    await mockStore(page, { theme });
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      if (path === '/market/custom-suppliers/own-1') {
        if (route.request().method() === 'PATCH') {
          isPublic = (route.request().postDataJSON() as { public: boolean }).public;
          return json(route, own('own-1', isPublic, 2));
        }
        return json(route, own('own-1', isPublic, isPublic ? 2 : 1));
      }
      if (path.startsWith('/market/custom-suppliers/own-1/')) return json(route, { items: [] });
      return route.fallback();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/suppliers/own/own-1');
    const card = page.getByTestId('share-supplier');
    await card.getByTestId('share-toggle').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('Make KB Halal public?');
    await page.screenshot({ path: resolve(SHOTS, `confirm-${theme}.png`) });
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Make public' }).click();
    await expect(card.getByTestId('share-toggle')).toHaveText('Stop sharing');
    await expect(card).toContainText('Public');
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(SHOTS, `public-${theme}.png`) });
  });

  test(`find and add another store's public supplier (${theme})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    const posts: string[] = [];
    await mockStore(page, { theme });
    await page.route('**/api/v1/**', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace(/^.*\/api\/v1/, '');
      if (path === '/market/public-suppliers')
        return json(route, {
          items: [
            {
              id: 'pub-1',
              name: 'KB Halal',
              logoUrl: null,
              phone: '010-1234-5678',
              note: 'Rice and oil, Ansan',
              sharedBy: 'Halal Mart',
              itemCount: 120,
              storeCount: 3,
              addedAs: null,
            },
          ],
          nextCursor: null,
        });
      if (path === '/market/public-suppliers/pub-1/add') {
        posts.push(path);
        return json(
          route,
          { customSupplierId: 'own-2', name: 'KB Halal', items: 2, linked: 1, newProducts: 0 },
          201,
        );
      }
      if (path === '/market/custom-suppliers/own-2') return json(route, own('own-2', false, 1));
      if (path.startsWith('/market/custom-suppliers/own-2/')) return json(route, { items: [] });
      if (path === '/market/suppliers') return json(route, { items: [] });
      if (path === '/market/custom-suppliers') return json(route, { items: [] });
      if (path === '/market/directory')
        return json(
          route,
          url.searchParams.get('cursor')
            ? { items: [listed('d-3', 'Quiet Foods', 4, 0)], nextCursor: null }
            : {
                items: [
                  listed('d-1', 'Big Wholesale', 340, 12),
                  listed('d-2', 'Seoul Spices', 120, 9),
                ],
                nextCursor: 'd-2',
              },
        );
      return route.fallback();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/suppliers');
    const list = page.getByTestId('public-suppliers');
    const cards = list.getByTestId('public-supplier');
    // All of them at once, the next page too: most products first, then most stores.
    await expect(cards.getByRole('heading')).toHaveText([
      'Big Wholesale',
      'Seoul Spices',
      'KB Halal',
      'Quiet Foods',
    ]);
    await expect(cards.first()).toContainText('340 products · 12 stores');
    await list.getByRole('heading', { name: 'Find a distributor' }).evaluate((el) => {
      window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90);
    });
    await page.screenshot({ path: resolve(SHOTS, `list-${theme}.png`) });
    await page.getByPlaceholder('Search by name').fill('nobody');
    await expect(list).toContainText('No listed distributors match.');
    await page.getByPlaceholder('Search by name').fill('kb');
    await expect(cards).toHaveCount(1);
    const shared = cards.first();
    await expect(shared).toContainText('Shared by Halal Mart');
    await shared.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(SHOTS, `find-${theme}.png`) });
    await shared.getByRole('button', { name: 'Add to my suppliers' }).click();
    await expect(page).toHaveURL(/\/app\/suppliers\/own\/own-2\?added=2/);
    expect(posts).toEqual(['/market/public-suppliers/pub-1/add']);
    await expect(page.getByTestId('added-public')).toContainText('2 items');
    await page.screenshot({ path: resolve(SHOTS, `added-${theme}.png`) });
    await expect(page.locator('nav.tabbar')).toBeVisible();
  });
}
