import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 167): what the store paid next to the tax invoices its
 * suppliers issued on Hometax, for Manual and connected suppliers. Admins only.
 */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-tax-invoices');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

interface Inv {
  id: string;
  supplierKind: string;
  supplierId: string;
  issuedOn: string;
  supplyAmount: number;
  vat: number;
  total: number;
  approvalNumber: string | null;
  note: string | null;
  removed: boolean;
  fileUrl: string | null;
  version: number;
}
/** A small stand-in for the server: the same sums, kept in memory. */
async function mock(page: Page) {
  const invoice = (over: Partial<Inv>): Inv => ({
    id: 'i-1',
    supplierKind: 'manual',
    supplierId: 'own-1',
    issuedOn: today,
    supplyAmount: 300000,
    vat: 30000,
    total: 330000,
    approvalNumber: '2026121541000012AB345678',
    note: null,
    removed: false,
    fileUrl: '/invoice.pdf',
    version: 1,
    ...over,
  });
  const s = {
    asked: [] as string[],
    invoices: [
      invoice({}),
      invoice({
        id: 'i-2',
        supplierKind: 'connected',
        supplierId: 'd-1',
        supplyAmount: 480000,
        vat: 0,
        total: 480000,
        approvalNumber: null,
        fileUrl: null,
      }),
    ],
  };
  const suppliers = [
    { kind: 'manual', supplierId: 'own-1', name: 'Global Service', paid: 740000 },
    { kind: 'connected', supplierId: 'd-1', name: 'Haydar Wholesale', paid: 480000 },
    { kind: 'manual', supplierId: 'own-2', name: 'Seoul Spice', paid: 0 },
  ];
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/market/tax-invoices' && req.method() === 'GET') {
      s.asked.push(url.search);
      const items = suppliers.map((x) => {
        const invoices = s.invoices.filter((i) => i.supplierId === x.supplierId);
        const on = invoices.filter((i) => !i.removed);
        const add = (k: 'total' | 'vat' | 'supplyAmount') => on.reduce((n, i) => n + i[k], 0);
        return {
          ...x,
          invoiced: add('total'),
          supplyAmount: add('supplyAmount'),
          vat: add('vat'),
          difference: x.paid - add('total'),
          invoices,
        };
      });
      const sum = (k: 'paid' | 'invoiced' | 'supplyAmount' | 'vat' | 'difference') =>
        items.reduce((n, i) => n + i[k], 0);
      return json(route, {
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to'),
        totals: {
          paid: sum('paid'),
          invoiced: sum('invoiced'),
          supplyAmount: sum('supplyAmount'),
          vat: sum('vat'),
          difference: sum('difference'),
        },
        items,
      });
    }
    if (path === '/market/tax-invoices') {
      const field = (n: string) =>
        new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`).exec(req.postData() ?? '')?.[1] ?? null;
      const supplyAmount = Number(field('supplyAmount'));
      const vat = Number(field('vat'));
      const i = invoice({
        id: `i-${s.invoices.length + 1}`,
        supplierKind: field('supplierKind')!,
        supplierId: field('supplierId')!,
        issuedOn: field('issuedOn')!,
        supplyAmount,
        vat,
        total: supplyAmount + vat,
        approvalNumber: field('approvalNumber'),
        fileUrl: null,
      });
      s.invoices.push(i);
      return json(route, i, 201);
    }
    const one = /\/market\/tax-invoices\/(i-\d+)(\/\w+)?$/.exec(path);
    if (one) {
      const i = s.invoices.find((x) => x.id === one[1])!;
      if (one[2]) i.removed = one[2] === '/remove';
      else Object.assign(i, req.postDataJSON());
      i.total = i.supplyAmount + i.vat;
      i.version++;
      return json(route, i);
    }
    return route.fallback();
  });
  return s;
}

for (const [theme, width, height] of [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[])
  test(`payments next to tax invoices (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    const shot = (name: string) =>
      page.screenshot({ path: resolve(SHOTS, `${name}-${theme}-${width}.png`) });
    await mockStore(page, { theme });
    const s = await mock(page);
    await page.setViewportSize({ width, height });
    await page.goto('/app/payments');
    await page.getByTestId('tax-open').click();
    await expect(page.getByTestId('tax-total')).toContainText('₩410,000');
    // A supplier with nothing in these dates is not in the list.
    const rows = page.getByTestId('tax-supplier');
    await expect(rows).toHaveCount(2);
    const manual = rows.filter({ hasText: 'Global Service' });
    await expect(manual).toContainText('₩410,000 not invoiced');
    await expect(rows.filter({ hasText: 'Haydar Wholesale' })).toContainText('Matches');
    await shot('list');
    await manual.locator('summary').click();
    await expect(manual.getByTestId('tax-invoice')).toContainText('20261215-41000012-AB345678');
    await manual.scrollIntoViewIfNeeded();
    await shot('supplier');

    // The form starts on the supplier with the most missing, and works out the VAT.
    await page.getByTestId('tax-add').click();
    const form = page.getByTestId('tax-form');
    await expect(form.getByLabel('Supplier')).toHaveValue('own-1');
    await form.getByLabel('Amount without VAT (₩)').fill('300000');
    await expect(form.getByLabel('VAT (₩)', { exact: true })).toHaveValue('30000');
    await expect(form.getByTestId('tax-form-total')).toContainText('₩330,000');
    await shot('add');
    await form.getByRole('tab', { name: 'VAT-free' }).click();
    await form.getByLabel('Amount without VAT (₩)').fill('410000');
    await form.getByTestId('tax-save').click();
    await expect(page.getByTestId('tax-total')).toContainText('₩0');
    expect(s.invoices[2]).toMatchObject({ supplierKind: 'manual', vat: 0, total: 410000 });

    // Filed by mistake: taken out, kept in the list, and can come back.
    const row = manual.getByTestId('tax-invoice').filter({ hasText: '₩410,000' });
    if (!(await row.isVisible())) await manual.locator('summary').click();
    await row.getByRole('button', { name: 'Edit' }).click();
    await page.getByTestId('tax-form').getByRole('button', { name: 'Remove' }).click();
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('tax-total')).toContainText('₩410,000');
    if (!(await row.isVisible())) await manual.locator('summary').click();
    await row.getByRole('button', { name: 'Put it back' }).click();
    await expect(page.getByTestId('tax-total')).toContainText('₩0');

    // Earlier periods, and other lengths.
    await page.getByRole('button', { name: 'Earlier' }).click();
    await page.getByRole('tab', { name: 'Year', exact: true }).click();
    await expect
      .poll(() => s.asked.at(-1))
      .toBe(`?from=${today.slice(0, 4)}-01-01&to=${today.slice(0, 4)}-12-31`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });

test('a Manager does not find tax invoices', async ({ page }) => {
  await mockStore(page, { role: 'manager' });
  await page.goto('/app/more');
  await expect(page.getByRole('link', { name: 'My items' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Tax invoices' })).toHaveCount(0);
});
