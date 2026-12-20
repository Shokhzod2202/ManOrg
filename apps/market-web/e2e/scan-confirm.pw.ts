import { join } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, THEMES, type Theme } from './mock-api';

/** Playwright runs with the store app as its working directory. */
const DOCS = join(process.cwd(), '..', '..', 'docs', 'scan-confirm');

const LOTS = [
  {
    id: 'lot-mar',
    quantity: 40,
    expiresOn: '2027-03-15',
    lotCode: null,
    location: { id: 'loc-1', name: 'Main' },
  },
  {
    id: 'lot-apr',
    quantity: 25,
    expiresOn: '2027-04-15',
    lotCode: null,
    location: { id: 'loc-1', name: 'Main' },
  },
];

const COPY: Record<string, { qty: string; text: string; path: string }> = {
  receive: {
    qty: '12',
    text: 'Stock in: adds 12 → stock goes from 65 to 77',
    path: 'receive',
  },
  count: {
    qty: '1',
    text: 'Log Count: sets total stock to 1 (now 65)',
    path: 'count',
  },
  waste: {
    qty: '3',
    text: 'Write off: removes 3 → stock goes from 65 to 62',
    path: 'out',
  },
  sale: {
    qty: '2',
    text: 'Sold: removes 2 → stock goes from 65 to 63',
    path: 'out',
  },
};

async function openRice(page: Page, theme: Theme, writes: { path: string; body: unknown }[]) {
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
          id: 'p1',
          name: 'Basmati rice 5 kg',
          productCode: 'RICE-5',
          halalStatus: 'halal',
        },
      }),
    ),
  );
  await page.route('**/api/v1/market/stock?*', (route) =>
    route.fulfill(
      json({
        items: [
          {
            productId: 'p1',
            name: 'Basmati rice 5 kg',
            productCode: 'RICE-5',
            onHand: 65,
            needsCount: false,
            nearestExpiry: '2027-03-15',
            expired: false,
            lots: LOTS,
          },
        ],
        nextCursor: null,
      }),
    ),
  );
  const record = (path: string) => async (route: Route) => {
    writes.push({ path, body: route.request().postDataJSON() });
    await route.fulfill(json({ id: 'saved', status: 'approved' }));
  };
  await page.route('**/api/v1/market/stock/count', record('count'));
  await page.route('**/api/v1/market/stock/receive', record('receive'));
  await page.route('**/api/v1/market/stock/out', record('out'));
  await page.goto('/app/scan');
  await page.getByLabel('Barcode').fill('8801111222333');
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(
    page.getByTestId('scan-result').getByRole('heading', { name: 'Basmati rice 5 kg' }),
  ).toBeVisible();
}

for (const theme of THEMES) {
  test(`each Scan action confirms before it writes (${theme})`, async ({ page }) => {
    const writes: { path: string; body: unknown }[] = [];
    await openRice(page, theme, writes);
    const card = page.getByTestId('scan-result');

    for (const [mode, spec] of Object.entries(COPY)) {
      await card.getByTestId(`scan-move-${mode}`).click();
      const form = card.getByTestId('scan-move-form');
      const field = form.getByRole('spinbutton');
      await field.fill(spec.qty);
      await form.getByRole('button', { name: 'Save' }).click();

      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute('aria-modal', 'true');
      await expect(page.getByTestId('scan-confirm-text')).toHaveText(spec.text);
      const panel = await dialog.boundingBox();
      const bar = await page.locator('nav.tabbar').boundingBox();
      expect(panel && bar && panel.y + panel.height).toBeLessThanOrEqual(bar.y + 1);
      const zDialog = await page
        .getByTestId('scan-confirm-wrap')
        .evaluate((el) => Number(getComputedStyle(el).zIndex));
      const zBar = await page
        .locator('nav.tabbar')
        .evaluate((el) => Number(getComputedStyle(el).zIndex));
      expect(zDialog).toBeGreaterThan(zBar);

      if (theme === 'modern' || theme === 'night') {
        const name =
          mode === 'receive'
            ? 'stock-in'
            : mode === 'count'
              ? 'log-count'
              : mode === 'waste'
                ? 'write-off'
                : 'sold';
        await page.screenshot({
          path: join(DOCS, `${theme}-${name}.png`),
          scale: 'css',
        });
      }

      await page.getByTestId('scan-confirm-cancel').click();
      await expect(dialog).toHaveCount(0);
      expect(writes).toHaveLength(0);
      await expect(field).toHaveValue(spec.qty);
    }

    for (const [mode, spec] of Object.entries(COPY)) {
      const before = writes.length;
      await card.getByTestId(`scan-move-${mode}`).click();
      const form = card.getByTestId('scan-move-form');
      await form.getByRole('spinbutton').fill(spec.qty);
      await form.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByTestId('scan-confirm-text')).toHaveText(spec.text);
      await page.getByTestId('scan-confirm-ok').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(writes).toHaveLength(before + 1);
      expect(writes.at(-1)?.path).toBe(spec.path);
    }

    const bodies = writes.map((w) => w.body);
    expect(bodies).toContainEqual({ lines: [{ productId: 'p1', quantity: 12 }] });
    expect(bodies).toContainEqual({ lines: [{ productId: 'p1', counted: 1 }] });
    expect(bodies).toContainEqual({
      kind: 'waste',
      lines: [{ productId: 'p1', quantity: 3 }],
    });
    expect(bodies).toContainEqual({
      kind: 'sale',
      lines: [{ productId: 'p1', quantity: 2 }],
    });
  });
}

test('Escape cancels, Tab stays in the dialog, and a dated count sets the whole shelf', async ({
  page,
}) => {
  const writes: { path: string; body: unknown }[] = [];
  await openRice(page, 'modern', writes);
  const card = page.getByTestId('scan-result');
  await card.getByTestId('scan-move-count').click();
  const form = card.getByTestId('scan-move-form');
  await form.getByRole('spinbutton').fill('1');
  await form.getByRole('button', { name: 'Save' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('scan-confirm-ok')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('scan-confirm-cancel')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('scan-confirm-ok')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('scan-confirm-cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([]);
  await expect(form.getByRole('spinbutton')).toHaveValue('1');

  await form
    .getByRole('textbox', { name: 'Expiry date (optional)', exact: true })
    .fill('2027-03-15');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('scan-confirm-text')).toHaveText(
    'Log Count: sets total stock to 1 (now 65), all expiring 2027-03-15. Other batches go to 0.',
  );
  await page.getByTestId('scan-confirm-cancel').click();
  expect(writes).toEqual([]);
  await expect(
    form.getByRole('textbox', { name: 'Expiry date (optional)', exact: true }),
  ).toHaveValue('2027-03-15');

  await form.getByRole('button', { name: 'Save' }).click();
  await page.getByTestId('scan-confirm-ok').click();
  expect(writes).toEqual([
    { path: 'count', body: { lines: [{ productId: 'p1', counted: 1, expiresOn: '2027-03-15' }] } },
  ]);
});
