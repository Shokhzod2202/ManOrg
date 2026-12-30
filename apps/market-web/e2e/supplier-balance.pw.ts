import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/** Decided 2026-12-29 (owner, issue 167): what is owed carries over once both sides confirm it. */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-balance');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
const named = (amount: number, mine: boolean) => ({
  id: 'b-1',
  asOf: '2026-12-28',
  amount,
  mine,
  decidedAt: null,
});

/** Answers `**\/balance` and `**\/balance/confirm`, and keeps what was sent. */
async function mockBalance(page: Page, start: object) {
  const sent: { path: string; body: unknown }[] = [];
  let state: Record<string, unknown> = { open: null, agreed: null, asOf: '2026-12-28', ...start };
  await page.route('**/api/v1/market/**/balance**', (route) => {
    const r = route.request();
    if (r.method() !== 'POST') return json(route, state);
    const body = r.postDataJSON() as { asOf: string; amount: number };
    const path = new URL(r.url()).pathname.replace(/^.*\/api\/v1/, '');
    sent.push({ path, body });
    state = path.endsWith('/confirm')
      ? { ...state, open: null, agreed: state.open }
      : { ...state, open: { ...named(body.amount, true), asOf: body.asOf } };
    return json(route, { open: state.open, agreed: state.agreed });
  });
  return sent;
}

async function mockStoreSide(page: Page) {
  const supplier = {
    id: 'own-1',
    name: 'Global Service',
    logoUrl: null,
    phone: null,
    note: null,
    archived: false,
    mergedInto: null,
    version: 1,
    categories: [],
    items: [],
  };
  await page.route('**/api/v1/market/custom-suppliers/own-1', (route) => json(route, supplier));
  await page.route('**/api/v1/market/custom-suppliers/own-1/finance?**', (route) =>
    json(route, {
      supplierId: 'own-1',
      name: 'Global Service',
      startedOn: '2026-12-01',
      openingBalance: 500000,
      received: 300000,
      paid: 400000,
      owed: 400000,
      unpricedLines: 0,
      from: '2026-10-01',
      to: '2026-12-29',
      period: { received: 300000, paid: 400000 },
      entries: [],
      version: 1,
    }),
  );
}

for (const [theme, width, height] of LOOKS)
  test(`the store names what it owes (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    await mockStoreSide(page);
    const sent = await mockBalance(page, {
      supplier: { id: 'd-1', name: 'Global Service Co.' },
      count: 400000,
    });
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1/order?tab=finance');
    const card = page.getByTestId('balance-agreement');
    await card.getByTestId('balance-name').click();
    // It starts from the store's own record, says so, and is sent only by the button.
    await expect(card.getByLabel('Amount (₩)')).toHaveValue('400000');
    await expect(card).toContainText('Starts from your own record.');
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}/store-${theme}-${width}.png` });
    expect(sent).toEqual([]);
    await card.getByTestId('balance-send').click();
    await expect(card).toContainText('Waiting for Global Service Co.');
    await expect(card.getByTestId('balance-confirm')).toHaveCount(0);
    // What the store keeps itself is still there.
    await expect(page.getByTestId('own-owed')).toHaveText('₩400,000');
    expect(sent).toEqual([
      {
        path: '/market/custom-suppliers/own-1/balance',
        body: { asOf: '2026-12-28', amount: 400000 },
      },
    ]);
  });

test('the store is told when their amount is not its own', async ({ page }) => {
  await mockStore(page);
  await mockStoreSide(page);
  const sent = await mockBalance(page, {
    supplier: { id: 'd-1', name: 'Global Service Co.' },
    count: 400000,
    open: named(420000, false),
  });
  await page.goto('/app/suppliers/own/own-1/order?tab=finance');
  const card = page.getByTestId('balance-agreement');
  await expect(card).toContainText('Your own record comes to ₩400,000.');
  await card.getByTestId('balance-confirm').click();
  await expect(card.getByTestId('balance-agreed')).toContainText('₩420,000');
  expect(sent).toEqual([
    { path: '/market/custom-suppliers/own-1/balance/confirm', body: { id: 'b-1' } },
  ]);
});

test('no card while nobody looks after the page', async ({ page }) => {
  await mockStore(page);
  await mockStoreSide(page);
  await mockBalance(page, { supplier: null, asOf: null, count: null });
  await page.goto('/app/suppliers/own/own-1/order?tab=finance');
  await expect(page.getByTestId('own-owed')).toBeVisible();
  await expect(page.getByTestId('balance-agreement')).toHaveCount(0);
});

for (const [theme, width, height] of LOOKS)
  test(`the supplier confirms or answers (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme, orgType: 'distributor' });
    await page.route('**/api/v1/market/shared-lists/a-1', (route) =>
      json(route, {
        id: 'a-1',
        status: 'active',
        store: { id: 's-1', name: 'Shohona Halal Mart' },
        supplierName: 'Global Service',
        archived: false,
        itemCount: 0,
        openOrders: 0,
        offeredAt: '2026-12-29T00:00:00Z',
        items: [],
        orders: [],
      }),
    );
    const sent = await mockBalance(page, { open: named(400000, false) });
    await page.setViewportSize({ width, height });
    await page.goto('/app/customers/shared/a-1?tab=finance');
    const card = page.getByTestId('balance-agreement');
    await expect(card).toContainText('Shohona Halal Mart asks you to confirm');
    await expect(card.getByTestId('balance-open')).toHaveText('₩400,000');
    await noSideScroll(page);
    await page.screenshot({ path: `${SHOTS}/supplier-${theme}-${width}.png` });
    await card.getByTestId('balance-other').click();
    await card.getByLabel('Amount (₩)').fill('420000');
    await card.getByTestId('balance-send').click();
    await expect(card).toContainText('Waiting for Shohona Halal Mart');
    expect(sent.map((s) => s.body)).toEqual([{ asOf: '2026-12-28', amount: 420000 }]);
  });
