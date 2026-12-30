import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, seoulDay, type Theme } from './mock-api';

/**
 * docs/critical-flows.md, tier 1, on the smallest phone (360×640) and in every language: one order
 * goes from the store's Place order to the distributor (Process, Check and confirm, Complete the
 * delivery) and back to the store's Approve delivery. Both phones share one pretend server, so a step
 * works only when the one before it did. At each step the button must be whole, readable and the
 * thing a finger hits.
 */
const SHOTS = resolve(process.cwd(), '../../docs/order-loop');
const DAY = seoulDay(1);
const STORE = { id: 'org-e2e', name: 'Shohona Halal Food Market Ansan' };
const SUPPLIER = { id: 'sup-1', name: 'Haydar International Halal Wholesale' };
const NAMES = [
  'Basmati rice Extra Long Grain Premium 5 kg',
  'Halal lamb shoulder, bone in, frozen',
];

type Json = Record<string, unknown>;

/** The order and its delivery, as the server would keep them. */
function world() {
  let order: Json | null = null;
  const calls: string[] = [];
  const products = NAMES.map((name, i) => ({
    id: `p${i + 1}`,
    name,
    productCode: `HX-${i + 1}`,
    packQuantity: null,
    packUnit: null,
    caseQuantity: 10,
    sellUnit: 'item',
    halalStatus: 'unknown',
    available: true,
    anchorPrice: 12_500,
    regularPrice: 12_500,
    yourPrice: 12_500,
    expiryDate: null,
    halalCertUntil: null,
    imageUrl: null,
    starred: false,
  }));
  const lines = () =>
    (order?.lines as { productId: string; productName: string; quantity: number }[]) ?? [];
  const delivery = () => order?.delivery as { id: string; status: string } | null | undefined;
  const invoice = () => ({
    id: 'd1',
    deliveryDate: DAY,
    status: delivery()!.status,
    totalValue: 12_500 * lines().reduce((n, l) => n + l.quantity, 0),
    paidValue: 0,
    remainingValue: 12_500 * lines().reduce((n, l) => n + l.quantity, 0),
    lines: lines().map((l) => ({
      productName: l.productName,
      deliveredQuantity: l.quantity,
      unitPrice: 12_500,
      lineValue: 12_500 * l.quantity,
    })),
  });

  const attach = (page: Page) =>
    page.route('**/api/v1/**', (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
      const method = req.method();
      const json = (body: unknown, status = 200) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      const change = (more: Json) => {
        calls.push(`${method} ${path}`);
        order = { ...order, ...more, version: Number(order?.version ?? 0) + 1 };
        return json(order);
      };
      if (path === '/market/suppliers')
        return json({
          items: [
            {
              linkId: 'link-1',
              status: 'approved',
              organization: {
                ...SUPPLIER,
                type: 'distributor',
                typeLabel: 'Distributor',
                phone: null,
                address: null,
              },
              tier: null,
              terms: {
                deliveryWeekdays: [1, 2, 3, 4, 5, 6, 7],
                cutoffDaysBefore: 1,
                cutoffTime: '18:00',
                minOrderValue: null,
              },
              nextDeliveryDays: [
                { date: DAY, orderBy: { date: seoulDay(0), time: '18:00' }, open: true },
              ],
              autoStockIn: false,
            },
          ],
        });
      if (path === `/market/suppliers/${SUPPLIER.id}/catalog`)
        return json({ items: products, promotions: [] });
      if (path === `/market/suppliers/${SUPPLIER.id}/credit`)
        return json({ limit: null, block: false, owed: 0, onOrder: 0, left: null });
      if (path === '/orders' && method === 'POST') {
        const body = req.postDataJSON() as { lines: { productId: string; quantity: number }[] };
        return change({
          id: 'o1',
          provider: SUPPLIER,
          contractor: STORE,
          deliveryDate: DAY,
          status: 'placed',
          lines: body.lines.map((l) => ({
            ...l,
            productName: products.find((p) => p.id === l.productId)!.name,
          })),
          value: { kind: 'estimate', amount: 25_000 },
          openChangeRequestIds: [],
          delivery: null,
        });
      }
      if (path === '/orders') return json({ items: order ? [order] : [] });
      if (path === '/orders/o1/pick-list')
        return json({
          items: lines().map((l) => ({
            productId: l.productId,
            name: l.productName,
            code: 'HX',
            barcode: null,
            quantity: l.quantity,
            caseQuantity: 10,
            boxes: 0,
            loose: l.quantity,
          })),
        });
      if (path === '/orders/o1/process') return change({ processingAt: '2026-12-30T01:00:00Z' });
      if (path === '/orders/o1/confirm') return change({ confirmedAt: '2026-12-30T02:00:00Z' });
      if (path === '/orders/o1') return json(order);
      if (path === `/deliveries/${STORE.id}/${DAY}` && method === 'PUT') {
        calls.push(`${method} ${path}`);
        order = { ...order, delivery: { id: 'd1', status: 'draft' } };
        return json(order.delivery);
      }
      if (path === '/deliveries/d1/complete')
        return change({ delivery: { id: 'd1', status: 'completed' } });
      if (path === '/deliveries/d1/confirm')
        return change({ delivery: { id: 'd1', status: 'confirmed' } });
      if (path === '/finance/deliveries')
        return json({
          items: ['completed', 'confirmed'].includes(delivery()?.status ?? '') ? [invoice()] : [],
        });
      return route.fallback();
    });
  return { attach, calls };
}

/** Whole on the screen, above the tab bar, not cut, and what a finger hits; then taps it. */
async function tap(page: Page, button: Locator, shot?: string) {
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  // Scrolling to it is fine; being stuck under the tab bar or a sheet is not.
  await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(350);
  const seen = await button.evaluate((el, scroller) => {
    const r = el.getBoundingClientRect();
    const hit = (x: number, y: number) => {
      const at = document.elementFromPoint(x, y);
      return !!at && (at === el || el.contains(at));
    };
    const words = document.createRange();
    words.selectNodeContents(el);
    const w = words.getBoundingClientRect();
    return {
      whole: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
      big: r.height >= 32 && r.width >= 40,
      wordsInside: w.left >= r.left - 1 && w.right <= r.right + 1 && w.bottom <= r.bottom + 1,
      hits: [0.15, 0.5, 0.85].every((x) => hit(r.left + r.width * x, r.top + r.height / 2)),
      // Nothing on the page is cut at the right: neither the page nor its scroller slides sideways.
      sideways: [document.documentElement, document.querySelector(scroller)!].map(
        (x) => x.scrollWidth - x.clientWidth,
      ),
    };
  }, SCROLLER);
  if (shot) await page.screenshot({ path: resolve(SHOTS, `${shot}.png`) });
  expect(seen).toEqual({ whole: true, big: true, wordsInside: true, hits: true, sideways: [0, 0] });
  await button.click();
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

const RUNS = [
  ['ru', 'modern'],
  ['ru', 'classic'],
  ['ru', 'warm'],
  ['ru', 'night'],
  ['uz', 'modern'],
  ['ko', 'modern'],
  ['en', 'modern'],
] as const satisfies readonly (readonly [string, Theme])[];

for (const [locale, theme] of RUNS) {
  test(`one order, from the store and back, at 360×640 (${locale}, ${theme})`, async ({
    browser,
  }) => {
    const { attach, calls } = world();
    const contexts: BrowserContext[] = [];
    const phone = async (orgType: 'contractor' | 'distributor') => {
      const context = await browser.newContext({
        viewport: { width: 360, height: 640 },
        isMobile: true,
        hasTouch: true,
      });
      contexts.push(context);
      const page = await context.newPage();
      await mockStore(page, { theme, orgType, locale });
      await attach(page);
      return page;
    };
    const shot = (n: string) => (locale === 'ru' && theme === 'modern' ? n : undefined);

    const store = await phone('contractor');
    await store.goto(`/app/order?supplier=${SUPPLIER.id}`);
    const more = store.locator('.order-form .stepper > button:last-child');
    await expect(more).toHaveCount(NAMES.length);
    for (let i = 0; i < NAMES.length; i++) await more.nth(i).click();
    await tap(store, store.getByTestId('review-open'));
    await tap(store, store.getByTestId('place-order'), shot('1-place-order'));
    await expect(store.getByTestId('open-orders')).toContainText(SUPPLIER.name);

    const seller = await phone('distributor');
    await seller.goto('/app');
    await expect(seller.getByTestId('new-order')).toContainText(STORE.name);
    await tap(seller, seller.getByTestId('process-order'), shot('2-process'));
    await expect(seller).toHaveURL(/\/app\/orders\/o1$/);
    await tap(seller, seller.getByTestId('order-next'), shot('3-check'));
    const confirm = seller.getByTestId('confirm-order');
    await tap(seller, confirm.locator('> button').last(), shot('4-confirm'));
    await expect(confirm).toBeHidden();
    await tap(seller, seller.getByTestId('complete-delivery'), shot('5-complete'));
    await tap(seller, seller.getByTestId('complete-delivery-yes'), shot('6-yes'));
    await expect(seller.getByTestId('complete-delivery')).toHaveCount(0);

    await store.goto('/app/invoices');
    await tap(store, store.getByTestId('invoice-row'));
    if (shot('7-invoice')) {
      await store.locator('.inv-table').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await store.screenshot({ path: resolve(SHOTS, '7-invoice.png') });
    }
    await tap(store, store.getByTestId('invoice-approve').getByRole('button'), shot('8-approve'));
    await expect(store.getByTestId('invoice-approve')).toHaveCount(0);

    expect(calls).toEqual([
      'POST /orders',
      'POST /orders/o1/process',
      'POST /orders/o1/confirm',
      `PUT /deliveries/${STORE.id}/${DAY}`,
      'POST /deliveries/d1/complete',
      'POST /deliveries/d1/confirm',
    ]);
    for (const c of contexts) await c.close();
  });
}
