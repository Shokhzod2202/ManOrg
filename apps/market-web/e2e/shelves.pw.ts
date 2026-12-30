import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, type Theme } from './mock-api';

/** Decided 2026-12-30: which shelf each product is on. A label is scanned, then its products. */
const SHOTS = resolve(process.cwd(), '../../docs/shelves');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];

async function open(page: Page, theme: Theme, on: boolean, role: 'admin' | 'employee' = 'admin') {
  const items = [
    ['p-1', 'Basmati rice 5 kg', 'A1', '8801'],
    ['p-2', 'Medjool dates 1 kg', 'A2', '8802'],
    ['p-3', 'Lindsay olives 170 g', null, '8803'],
    ['p-4', 'Halal sausages 500 g', null, '8804'],
  ].map(([productId, name, shelf, barcode]) => ({
    productId: productId!,
    name: name!,
    productCode: null,
    shelf: shelf as string | null,
    barcodes: [barcode!],
  }));
  let turned = on;
  await mockStore(page, { theme, role });
  await page.route('**/api/v1/market/shelves**', (route) => {
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (route.request().url().endsWith('/products')) {
      const b = route.request().postDataJSON() as { shelf: string | null; productIds: string[] };
      const hit = items.filter((i) => b.productIds.includes(i.productId));
      const was = hit.map((i) => ({ productId: i.productId, name: i.name, before: i.shelf }));
      for (const i of hit) i.shelf = b.shelf;
      return json({ shelf: b.shelf, items: was });
    }
    if (route.request().method() === 'PUT')
      turned = (route.request().postDataJSON() as { on: boolean }).on;
    return json({
      on: turned,
      shelves: turned ? [...new Set(items.flatMap((i) => i.shelf ?? []))].sort() : [],
      items: turned ? items : [],
    });
  });
  await page.goto('/app/shelves');
}
/** A USB scanner, or a typed code, does the same as the camera. */
async function scan(page: Page, code: string) {
  await page.getByLabel('Barcode', { exact: true }).fill(code);
  await page.getByLabel('Barcode', { exact: true }).press('Enter');
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`shelf locations (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, theme, true);
    await expect(page.getByTestId('shelf-place')).toBeVisible();

    // A product before a shelf: told what to do, nothing saved.
    await scan(page, '8803');
    await expect(page.getByText('Scan the shelf label first')).toBeVisible();
    await scan(page, 'SHELF:B1');
    await expect(page.getByTestId('shelf-now')).toHaveText('B1');
    await scan(page, '8803');
    await scan(page, '8802');
    const done = page.getByTestId('shelf-done');
    await expect(done).toContainText('A2 → B1');
    await expect(done).toContainText('Lindsay olives');
    await page.screenshot({ path: resolve(SHOTS, `place-${theme}-${width}.png`) });
    // Undo puts it back where it was.
    await done.getByRole('button', { name: 'Undo' }).first().click();
    await expect(done).not.toContainText('Medjool');

    await page.getByTestId('shelves-find').click();
    const find = page.getByTestId('shelf-find');
    await expect(find.getByRole('button', { name: /Medjool dates/ })).toContainText('A2');
    await expect(find.getByRole('button', { name: /Lindsay olives/ })).toContainText('B1');
    await find.getByRole('button', { name: /Halal sausages/ }).click();
    await page.screenshot({ path: resolve(SHOTS, `find-${theme}-${width}.png`) });
    await find.getByLabel('Shelf', { exact: true }).last().fill('c 3');
    await find.getByRole('button', { name: 'Choose' }).click();
    await expect(find.getByRole('button', { name: /Halal sausages/ })).toContainText('C3');

    await page.getByTestId('shelves-labels').click();
    await expect(page.getByTestId('print-labels')).toContainText('Print 12 labels (A1–C4)');
    await page.screenshot({ path: resolve(SHOTS, `labels-${theme}-${width}.png`) });
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test('only the labels are printed', async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await open(page, 'night', true);
  await page.getByTestId('shelves-labels').click();
  await page.getByTestId('print-labels').click();
  await page.waitForTimeout(600);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('shelf-print')).toBeVisible();
  await expect(page.getByTestId('shelf-print').locator('svg')).toHaveCount(12);
  await expect(page.getByTestId('print-labels')).toBeHidden();
  await page.screenshot({ path: resolve(SHOTS, 'print.png') });
});

test('off: an admin turns it on, staff are told who can', async ({ page, context }) => {
  await open(page, 'modern', false);
  await page.getByTestId('shelves-on').click();
  await expect(page.getByTestId('shelf-place')).toBeVisible();
  const clerk = await context.newPage();
  await open(clerk, 'modern', false, 'employee');
  await expect(clerk.getByTestId('shelves-off')).toContainText('An admin can turn it on.');
  await expect(clerk.getByTestId('shelves-on')).toHaveCount(0);
});
