import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 166): a Manual supplier has its own categories. The store sets
 * them on the supplier's page, and the Order page shows them as chips: All, each one, and Other.
 */
const DIR = join(__dirname, '../../../docs/manual-supplier-categories');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

type Cat = { id: string; name: string; sortOrder: number; archived: boolean; version: number };
const NAMES = [
  ['Cola 1.5 L', 'c-drinks'],
  ['Montella Pear 450 ml', 'c-drinks'],
  ['Rye flour 0.95 kg', 'c-grocery'],
  ['Buckwheat 800 g', 'c-grocery'],
  ['Paper bag', null],
] as const;

for (const [theme, width, height] of [
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
  ['modern', 360, 640],
] as const satisfies readonly (readonly [Theme, number, number])[]) {
  test(`a Manual supplier's own categories (${theme}, ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockStore(page, { theme });
    let cats: Cat[] = ['Drinks', 'Grocery'].map((name, i) => ({
      id: `c-${name.toLowerCase()}`,
      name,
      sortOrder: i,
      archived: false,
      version: 1,
    }));
    // 40 items: a list long enough to have its own search.
    const items = Array.from({ length: 40 }, (_, i) => {
      const [name, categoryId] = NAMES[i] ?? [`Sauce no. ${i}`, null];
      return {
        id: `i${i}`,
        productId: `p${i}`,
        name,
        supplierName: null,
        categoryId: categoryId as string | null,
        productCode: null,
        barcode: `460717184${String(i).padStart(4, '0')}`,
        imageKey: null,
        imageUrl: null,
        thumbnailUrl: null,
        unit: 'box',
        unitsPerBox: 12,
        price: 19200,
        archived: false,
        version: 1,
      };
    });
    const sent: unknown[] = [];
    await page.route('**/api/v1/market/**', (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
      const own = '/market/custom-suppliers/own-1';
      if (path === `${own}/categories`) {
        const { name } = req.postDataJSON() as { name: string };
        const made = {
          id: `c-${name.toLowerCase()}`,
          name,
          sortOrder: cats.length,
          archived: false,
          version: 1,
        };
        cats = [...cats, made];
        return json(route, made, 201);
      }
      if (path.startsWith(`${own}/categories/`)) {
        const id = path.split('/').pop()!;
        const body = req.postDataJSON() as { sortOrder?: number; archived?: boolean };
        sent.push({ id, ...body });
        const c = cats.find((x) => x.id === id)!;
        const others = cats.filter((x) => x.id !== id);
        if (!body.archived) others.splice(body.sortOrder ?? 0, 0, c);
        cats = others;
        return json(route, c);
      }
      if (path === `${own}/item-categories`) {
        const body = req.postDataJSON() as { categoryId: string | null; itemIds: string[] };
        for (const i of items) if (body.itemIds.includes(i.id)) i.categoryId = body.categoryId;
        return json(route, { moved: body.itemIds.length });
      }
      if (path.startsWith(`${own}/items/`)) {
        const i = items.find((x) => x.id === path.split('/').pop())!;
        Object.assign(i, req.postDataJSON());
        return json(route, i);
      }
      if (path === own)
        return json(route, {
          id: 'own-1',
          name: 'Global Service',
          logoUrl: null,
          phone: null,
          note: null,
          archived: false,
          mergedInto: null,
          autoStockIn: false,
          public: false,
          itemCount: items.length,
          version: 1,
          categories: cats,
          items,
        });
      if (path === `${own}/orders`) return json(route, { items: [] });
      if (path === '/market/order-drafts') return json(route, { items: [] });
      return route.fallback();
    });
    page.on('dialog', (d) => void d.accept());
    mkdirSync(DIR, { recursive: true });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth);

    // The supplier's page: add one, move it up, and pick categories for items.
    await page.goto('/app/suppliers/own/own-1');
    const card = page.getByTestId('own-supplier-categories');
    await card.locator('summary').first().click();
    await card.getByLabel('New category name').fill('Sauces');
    await card.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(card.locator('.cat-row')).toHaveCount(3);
    await card.getByRole('button', { name: 'Move Sauces up' }).click();
    await expect(card.locator('.cat-row').nth(1)).toContainText('Sauces');
    expect(sent).toEqual([{ id: 'c-sauces', sortOrder: 1 }]);
    await card.getByLabel('New category name').blur();
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `categories-${theme}-${width}.png`) });
    await card.locator('summary').first().click();

    const search = page.getByLabel('Search this list');
    await search.fill('sauce');
    await page.getByTestId('move-shown').selectOption('c-sauces');
    const chips = page.getByTestId('own-supplier-cats');
    await expect(chips).toContainText('Sauces 35');
    await search.fill('');
    await page.getByLabel('Category', { exact: true }).locator('visible=true').first().waitFor();
    await search.fill('paper');
    await page.locator('select[aria-label="Category"]').selectOption('c-grocery');
    await search.fill('');
    await expect(chips.getByRole('button')).toHaveText([
      'All 40',
      'Drinks 2',
      'Sauces 35',
      'Grocery 3',
    ]);
    items[4]!.categoryId = null;
    await search.blur();
    await chips.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `items-${theme}-${width}.png`) });
    expect(await wide()).toBeLessThanOrEqual(width);

    // The Order page: chips filter the cards; a search looks in all of them again.
    await page.goto('/app/suppliers/own/own-1/order');
    const cards = page.locator('article.product-card');
    await expect(chips.getByRole('button')).toHaveText([
      'All 40',
      'Drinks 2',
      'Sauces 35',
      'Grocery 2',
      'Other 1',
    ]);
    await chips.getByRole('button', { name: 'Drinks' }).click();
    await expect(cards).toHaveCount(2);
    await page.getByRole('button', { name: 'More Cola 1.5 L' }).click();
    await page.screenshot({ path: join(DIR, `order-${theme}-${width}.png`) });
    expect(await wide()).toBeLessThanOrEqual(width);
    await chips.getByRole('button', { name: 'Other' }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Paper bag');
    const find = page.getByLabel('Search your items by name or barcode');
    await find.fill('rye');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Rye flour');
    await find.fill('');
    await find.blur();
    // What was picked in one category is still in the order.
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review-line')).toContainText('Cola 1.5 L');
    await expect(page.getByTestId('order-and-generate')).toBeVisible();
  });
}
