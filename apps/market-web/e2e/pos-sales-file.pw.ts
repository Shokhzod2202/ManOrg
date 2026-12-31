import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, seoulDay, type Theme } from './mock-api';

/** Decided 2026-12-30: a kiosk's sales file is seen day by day, then recorded once. */
const SHOTS = resolve(process.cwd(), '../../docs/pos-sales-file');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const [d0, d1, d2, d3] = [0, -1, -2, -3].map((n) => seoulDay(n)) as [
  string,
  string,
  string,
  string,
];
const FILE = `상품별 매출현황
영업일자,바코드,상품명,판매수량,실매출액
${d3},8801,Cola 1.5 L,12,24000
${d2},8801,Cola 1.5 L,3,6000
${d2},8802,Naan bread 4 pack,5,20000
${d1},8801,Cola 1.5 L,4,8000
${d1},8899,Fig jam 300 g,2,11000
${d0},8801,Cola 1.5 L,1,2000`;
const NAMES: Record<string, string> = { '8801': 'cola', '8802': 'naan' };

async function open(page: Page, theme: Theme) {
  const sent: { importKey: string; lines: unknown[] }[] = [];
  await mockStore(page, { theme });
  await page.route('**/api/v1/market/sales/pos-check', (route) => {
    const body = route.request().postDataJSON() as { items: { barcode: string }[]; days: string[] };
    return route.fulfill({
      json: {
        today: d0,
        items: body.items.map((i) =>
          NAMES[i.barcode]
            ? {
                productId: NAMES[i.barcode],
                name: NAMES[i.barcode],
                unitsPerScan: 1,
                by: 'barcode',
              }
            : { productId: null, reason: 'unknown' },
        ),
        days: body.days.map((day) => ({
          day,
          parts: day === d3 ? 1 : 0,
          productIds: day === d3 ? ['cola'] : [],
          importedAt: day === d3 ? `${d2}T00:00:00Z` : null,
          otherUnits: day === d2 ? 2 : 0,
          appUnits: day === d1 ? 3 : 0,
        })),
      },
    });
  });
  await page.route('**/api/v1/market/stock/out', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ json: { recorded: 1, short: [], duplicate: false } });
  });
  await page.goto('/app/reports/import');
  return sent;
}
const choose = (page: Page, text = FILE) =>
  page
    .getByTestId('pos-file')
    .setInputFiles({ name: 'sales.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });

for (const [theme, width, height] of LOOKS)
  test(`each day before it is recorded (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const sent = await open(page, theme);
    await expect(page.getByRole('button', { name: 'Choose the sales file' })).toBeVisible();
    mkdirSync(SHOTS, { recursive: true });
    if (theme === 'modern')
      await page.screenshot({ path: `${SHOTS}/choose-${width}.png`, scale: 'css' });
    await choose(page);
    await expect(page.getByTestId(`pos-day-${d3}`)).toContainText('Already in');
    await expect(page.getByTestId(`pos-day-${d2}`)).toContainText('2 sold are recorded that day');
    await expect(page.getByTestId(`pos-day-${d0}`)).toContainText('Not over yet');
    await expect(page.getByTestId('pos-left')).toContainText('Items left out: 1');
    const wide = await page.locator(SCROLLER).evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(wide).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/days-${theme}-${width}.png`, scale: 'css' });

    // The day with sales already recorded by hand starts unticked: the owner decides.
    await expect(page.getByTestId(`pos-day-${d2}`).getByRole('checkbox')).not.toBeChecked();
    await expect(page.getByTestId('pos-record')).toHaveText('Record 1 day · ₩8,000');
    await page.getByTestId('pos-record').click();
    await expect(page.getByTestId('pos-done')).toContainText('1 day, 4 sold, ₩8,000');
    expect(sent).toEqual([
      expect.objectContaining({
        importKey: `pos-${d1}`,
        lines: [{ productId: 'cola', quantity: 4, unitPrice: 2000, soldAt: d1 }],
      }),
    ]);
  });

test('pasted cells with no dates and odd headings: the owner says what is what', async ({
  page,
}) => {
  const sent = await open(page, 'modern');
  await page.getByTestId('pos-paste').fill('8801\tCola\t4\t8000\n8802\tNaan\t1\t4000');
  await page.getByRole('button', { name: 'Read these cells' }).click();
  await expect(page.getByText('Choose the column with the units sold')).toBeVisible();
  await page.getByTestId('pos-col-barcode').selectOption('0');
  await page.getByTestId('pos-col-quantity').selectOption('2');
  await page.getByTestId('pos-col-amount').selectOption('3');
  await expect(page.getByTestId(`pos-day-${d1}`)).toContainText('₩12,000');
  await page.getByTestId('pos-record').click();
  await expect(page.getByTestId('pos-done')).toBeVisible();
  expect(sent[0]!.importKey).toBe(`pos-${d1}`);
});

test('a file it cannot read says what to do', async ({ page }) => {
  await open(page, 'modern');
  await page.getByTestId('pos-file').setInputFiles({
    name: 'old.xls',
    mimeType: 'application/vnd.ms-excel',
    buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]),
  });
  await expect(page.getByText('This is an old Excel file (.xls).')).toBeVisible();
});

test('Sales reports leads to it', async ({ page }) => {
  await mockStore(page, { theme: 'modern' });
  await page.goto('/app/reports');
  await page.getByTestId('rep-import').click();
  await expect(page.getByRole('heading', { name: 'Bring in a sales file' })).toBeVisible();
});
