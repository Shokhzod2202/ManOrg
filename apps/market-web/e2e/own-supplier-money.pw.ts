import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 167): a store keeps what it owes a Manual supplier: a starting
 * balance, orders taken into stock and the payments it logs. Admins only.
 */
const SHOTS = resolve(process.cwd(), '../../docs/manual-supplier-payments');
const day = (offset: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    new Date(Date.now() + offset * 86_400_000),
  );
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

interface Pay {
  id: string;
  amount: number;
  paidOn: string;
  method: string;
  note: string | null;
  removed: boolean;
  proofUrl: string | null;
  version: number;
}
const ORDERS = [
  { id: 'o-41', number: 41, date: day(-7), amount: 458000 },
  { id: 'o-40', number: 40, date: day(-14), amount: 282000 },
];
/** A small stand-in for the server: the same sums, kept in memory. */
async function mock(page: Page, started: boolean) {
  const s = {
    startedOn: started ? day(-30) : (null as string | null),
    opening: started ? 100000 : 0,
    version: 3,
    keys: [] as string[],
    pays: (started
      ? [
          {
            id: 'p-1',
            amount: 500000,
            paidOn: day(-10),
            method: 'transfer',
            note: 'First half',
            removed: false,
            proofUrl: '/receipt.png',
            version: 1,
          },
        ]
      : []) as Pay[],
  };
  const counted = () => s.pays.filter((p) => !p.removed);
  const received = 740000;
  const paid = () => counted().reduce((n, p) => n + p.amount, 0);
  const owed = () => (s.startedOn ? s.opening + received - paid() : null);
  const finance = () => ({
    supplierId: 'own-1',
    name: 'Global Service',
    startedOn: s.startedOn,
    openingBalance: s.opening,
    received: s.startedOn ? received : 0,
    paid: paid(),
    owed: owed(),
    unpricedLines: 0,
    from: day(-90),
    to: day(0),
    period: { received, paid: paid() },
    entries: s.startedOn
      ? [
          ...ORDERS.map((o) => ({ kind: 'order', unpricedLines: 0, ...o })),
          ...s.pays.map((p) => ({ kind: 'payment', date: p.paidOn, counts: !p.removed, ...p })),
        ].sort((a, b) => b.date.localeCompare(a.date))
      : [],
    version: s.version,
  });
  const supplier = {
    id: 'own-1',
    name: 'Global Service',
    logoUrl: null,
    phone: '010-0000-0000',
    note: null,
    archived: false,
    mergedInto: null,
    autoStockIn: false,
    public: false,
    itemCount: 0,
    version: 1,
    categories: [],
    items: [],
  };
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    const at = '/market/custom-suppliers/own-1';
    if (path === '/market/custom-suppliers') return json(route, { items: [supplier] });
    if (path === '/market/custom-suppliers/balances')
      return json(route, {
        items: [
          {
            supplierId: 'own-1',
            name: supplier.name,
            archived: false,
            startedOn: s.startedOn,
            owed: owed(),
            unpricedLines: 0,
          },
        ],
      });
    if (path === at) return json(route, supplier);
    if (path === `${at}/finance`) return json(route, finance());
    if (path === `${at}/finance/start`) {
      const b = req.postDataJSON() as { startedOn: string; openingBalance: number };
      s.startedOn = b.startedOn;
      s.opening = b.openingBalance;
      s.version++;
      return json(route, finance());
    }
    if (path === `${at}/payments`) {
      const field = (n: string) =>
        new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`).exec(req.postData() ?? '')?.[1] ?? null;
      s.keys.push(req.headers()['idempotency-key'] ?? '');
      const p = {
        id: `p-${s.pays.length + 1}`,
        amount: Number(field('amount')),
        paidOn: field('paidOn')!,
        method: field('method')!,
        note: field('note'),
        removed: false,
        proofUrl: null,
        version: 1,
      };
      s.pays.push(p);
      return json(route, p, 201);
    }
    const one = /\/payments\/(p-\d+)(\/\w+)?$/.exec(path);
    if (one) {
      const p = s.pays.find((x) => x.id === one[1])!;
      if (one[2]) p.removed = one[2] === '/remove';
      else Object.assign(p, req.postDataJSON());
      p.version++;
      return json(route, p);
    }
    if (path === '/market/order-drafts') return json(route, { items: [] });
    if (path === '/market/suppliers' || path === '/payments') return json(route, { items: [] });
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
  test(`what a Manual supplier is owed (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    const shot = (name: string) =>
      page.screenshot({ path: resolve(SHOTS, `${name}-${theme}-${width}.png`) });
    await mockStore(page, { theme });
    const s = await mock(page, true);
    await page.setViewportSize({ width, height });
    await page.goto('/app/distributors');
    await expect(page.getByTestId('manual-owed')).toContainText('340,000');
    await shot('suppliers');
    await page.getByTestId('manual-supplier').click();
    await page.getByRole('tab', { name: 'Finance' }).click();
    await expect(page.getByTestId('own-owed')).toHaveText('₩340,000');
    await expect(page.getByTestId('money-order')).toHaveCount(2);
    await shot('finance');

    await page.getByTestId('log-payment').click();
    const form = page.getByTestId('log-payment-form');
    await form.getByLabel('Amount (₩)').fill('240000');
    await form.getByLabel('Paid by').selectOption('cash');
    await form.scrollIntoViewIfNeeded();
    await shot('log');
    await form.getByTestId('log-payment-save').click();
    await expect(page.getByTestId('own-owed')).toHaveText('₩100,000');
    expect(s.keys[0]).toMatch(/^[\w-]{36}$/);
    expect(s.pays[1]).toMatchObject({ amount: 240000, method: 'cash', paidOn: day(0) });

    // A payment logged by mistake is taken out, stays in the list and can come back.
    const row = page.getByTestId('money-payment').filter({ hasText: 'Cash' });
    await row.getByRole('button', { name: 'Edit' }).click();
    await page.getByTestId('edit-payment').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('₩240,000');
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('own-owed')).toHaveText('₩340,000');
    await expect(row).toContainText('Removed, not counted');
    await row.scrollIntoViewIfNeeded();
    await shot('removed');
    await row.getByRole('button', { name: 'Put it back' }).click();
    await expect(page.getByTestId('own-owed')).toHaveText('₩100,000');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );

    // The Payments page counts it, and logs from there too.
    await page.goto('/app/payments');
    await expect(page.getByTestId('total')).toContainText('₩100,000');
    await expect(page.getByTestId('own-balance')).toContainText('Global Service');
    await shot('payments');
    await page.getByTestId('log-own-payment').click();
    await expect(form.getByLabel('Supplier')).toHaveValue('own-1');
    await form.getByLabel('Amount (₩)').fill('100000');
    await form.getByTestId('log-payment-save').click();
    await expect(page.getByTestId('own-balance')).toContainText('Settled');
  });

test('asks for a starting balance first, and shows no debt before', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  await mockStore(page);
  const s = await mock(page, false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/distributors');
  await expect(page.getByTestId('manual-supplier')).toBeVisible();
  await expect(page.getByTestId('manual-owed')).toHaveCount(0);
  await page.goto('/app/suppliers/own/own-1/order?tab=finance');
  const form = page.getByTestId('start-money');
  await expect(form.getByLabel('Start from')).toHaveValue(`${day(0).slice(0, 8)}01`);
  await page.screenshot({ path: resolve(SHOTS, 'start-modern-390.png') });
  await form.getByRole('tab', { name: 'They owed me' }).click();
  await form.getByLabel('Amount owed that morning (₩)').fill('40000');
  await form.getByTestId('start-save').click();
  await expect(page.getByTestId('own-owed')).toHaveText('₩700,000');
  expect(s.opening).toBe(-40000);
  await page.getByTestId('change-start').click();
  await expect(form.getByLabel('Amount owed that morning (₩)')).toHaveValue('40000');
});

test('a Manager orders and sees invoices, not the money', async ({ page }) => {
  await mockStore(page, { role: 'manager' });
  await mock(page, true);
  const asked: string[] = [];
  page.on('request', (r) => {
    if (/balances|\/finance/.test(r.url())) asked.push(r.url());
  });
  await page.goto('/app/distributors');
  await expect(page.getByTestId('manual-supplier')).toBeVisible();
  await page.goto('/app/suppliers/own/own-1/order?tab=finance');
  await expect(page.getByRole('tab', { name: 'Invoices' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Finance' })).toHaveCount(0);
  await expect(page.getByTestId('own-money')).toHaveCount(0);
  expect(asked).toEqual([]);
});
