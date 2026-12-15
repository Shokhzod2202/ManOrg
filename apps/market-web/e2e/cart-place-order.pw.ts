import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, seoulDay, type Theme } from './mock-api';

/** Written by the phone-layout run. CI's cwd is apps/market-web. */
const SHOTS = resolve(process.cwd(), '../../docs/cart-place-order');

const SUPPLIER_ID = 'sup-1';

function supplier() {
  return {
    linkId: 'link-1',
    status: 'approved' as const,
    organization: {
      id: SUPPLIER_ID,
      name: 'Haydar Wholesale',
      type: 'distributor',
      typeLabel: 'Distributor',
      phone: null,
      address: null,
    },
    tier: null,
    terms: {
      deliveryWeekdays: [1, 2, 3, 4, 5],
      cutoffDaysBefore: 1,
      cutoffTime: '18:00',
      minOrderValue: null,
    },
    nextDeliveryDays: [
      { date: seoulDay(1), orderBy: { date: seoulDay(0), time: '18:00' }, open: true },
    ],
    autoStockIn: false,
  };
}

function products(prefix: string, count = 30) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i + 1}`,
    name: `Product ${i + 1}`,
    productCode: null,
    packQuantity: null,
    packUnit: null,
    caseQuantity: null,
    sellUnit: 'item',
    halalStatus: 'unknown',
    available: true,
    anchorPrice: 4000,
    regularPrice: 4000,
    yourPrice: 4000,
    expiryDate: null,
    halalCertUntil: null,
    imageUrl: null,
    starred: false,
  }));
}

function ownSupplier() {
  return {
    id: 'own-1',
    name: 'Corner mill',
    archived: false,
    items: Array.from({ length: 30 }, (_, i) => ({
      id: `item-${i + 1}`,
      name: `Product ${i + 1}`,
      barcode: null,
      imageUrl: null,
      unit: 'piece' as const,
      unitsPerBox: 1,
      price: 1500,
      archived: false,
    })),
  };
}

/** A 34px home-indicator inset. Chromium cannot set env(), so the test shim is used. */
async function deviceInset(page: Page, px = 34) {
  await page.locator('nav.tabbar').waitFor();
  await page.addStyleTag({
    content: `:root{--safe-area-inset-bottom:${px}px;--tg-safe-area-inset-bottom:${px}px;--tg-content-safe-area-inset-bottom:0px}`,
  });
}

async function mockOrder(page: Page) {
  const json = (route: { fulfill: (o: object) => Promise<void> }, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const s = supplier();
  // Registered after mockStore, so this runs first and falls through for the rest.
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    if (path === '/market/suppliers') return json(route, { items: [s] });
    if (path.startsWith('/market/suppliers/') && path.endsWith('/catalog'))
      return json(route, { items: products('p'), promotions: [] });
    if (path === '/market/custom-suppliers/own-1') return json(route, ownSupplier());
    return route.fallback();
  });
}

/** One + on every card. Clicks are sequential because each line reads the quantities so far. */
async function addAll(page: Page) {
  await page.locator('.order-form .stepper').first().waitFor();
  const added = await page.evaluate(async () => {
    const buttons = [
      ...document.querySelectorAll<HTMLButtonElement>('.order-form .stepper > button:last-child'),
    ];
    for (const button of buttons) {
      button.click();
      await new Promise((r) => requestAnimationFrame(r));
    }
    return buttons.length;
  });
  expect(added).toBe(30);
  await expect(page.locator('.order-pill-count')).toHaveText('30');
}

async function scrollTop(page: Page) {
  return page.locator(SCROLLER).evaluate((el) => el.scrollTop);
}

/**
 * A finger moving up inside the sheet. Touch emulation is on (iPhone 13: hasTouch, isMobile).
 * If the engine does not turn that drag into a scroll, a wheel on the same spot does.
 */
async function swipeSheet(page: Page, scroller: Locator) {
  const before = await scroller.evaluate((el) => el.scrollTop);
  const box = (await scroller.boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const startY = Math.round(box.y + box.height * 0.72);
  const endY = Math.round(box.y + Math.min(48, box.height * 0.2));
  const client = await page.context().newCDPSession(page);
  const point = (y: number) => [{ x, y, id: 1, radiusX: 2, radiusY: 2, force: 1 }];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(startY) });
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    const y = Math.round(startY + ((endY - startY) * i) / steps);
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(y) });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
  const afterTouch = await scroller.evaluate((el) => el.scrollTop);
  if (afterTouch > before + 20) return;
  await page.mouse.move(x, startY);
  await page.mouse.wheel(0, 480);
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`Place order stays above the tab bar (${theme})`, async ({ page }) => {
    await mockStore(page, { theme });
    await mockOrder(page);
    await page.goto(`/app/order?supplier=${SUPPLIER_ID}`);
    await expect(page.getByRole('heading', { name: 'Haydar Wholesale', level: 1 })).toBeVisible();
    await deviceInset(page);
    await addAll(page);
    await page.locator(SCROLLER).evaluate((el) => {
      el.scrollTop = 220;
    });
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review')).toBeVisible();
    await expect(page.getByText('Delivery day')).toBeVisible();
    // The click may nudge the catalog to bring Review into view. From here it must stay put.
    const parked = await scrollTop(page);
    expect(parked).toBeGreaterThan(100);

    if (theme === 'modern' || theme === 'classic') {
      await page.screenshot({ path: resolve(SHOTS, `after-${theme}.png`) });
    }
    await expectOrderAction(page, 'place-order');

    const sheet = page.getByTestId('review-scroll');
    const sheetBefore = await sheet.evaluate((el) => el.scrollTop);
    await swipeSheet(page, sheet);
    const sheetAfter = await sheet.evaluate((el) => el.scrollTop);
    expect(sheetAfter).toBeGreaterThan(sheetBefore + 20);
    expect(await scrollTop(page)).toBe(parked);

    await sheet.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const last = page.getByTestId('review-line').last();
    await expect(last).toBeVisible();
    await expect(last).toContainText('Product 30');
    const lastBox = (await last.boundingBox())!;
    const foot = (await page.getByTestId('review-foot').boundingBox())!;
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(foot.y + 1);

    await page.getByTestId('review').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByTestId('review')).toBeHidden();
    expect(await scrollTop(page)).toBe(parked);
  });
}

test('the supplier catalog uses the same review sheet', async ({ page }) => {
  await mockStore(page, { theme: 'classic' });
  await mockOrder(page);
  await page.goto(`/app/distributors/${SUPPLIER_ID}`);
  await expect(page.getByRole('heading', { name: 'Haydar Wholesale', level: 1 })).toBeVisible();
  await deviceInset(page);
  await addAll(page);
  await page.locator(SCROLLER).evaluate((el) => {
    el.scrollTop = 180;
  });
  await page.getByTestId('review-open').click();
  await expect(page.getByTestId('review')).toBeVisible();
  const parked = await scrollTop(page);
  expect(parked).toBeGreaterThan(100);
  await expectOrderAction(page, 'place-order');
  const sheet = page.getByTestId('review-scroll');
  const before = await sheet.evaluate((el) => el.scrollTop);
  await swipeSheet(page, sheet);
  expect(await sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(before + 20);
  expect(await scrollTop(page)).toBe(parked);
});

for (const theme of ['modern', 'classic'] as const satisfies readonly Theme[]) {
  test(`own-supplier review keeps the action above the tab bar (${theme})`, async ({ page }) => {
    await mockStore(page, { theme });
    await mockOrder(page);
    await page.goto('/app/suppliers/own/own-1/order');
    await expect(page.getByRole('heading', { name: 'Corner mill', level: 1 })).toBeVisible();
    await deviceInset(page);
    await addAll(page);
    await page.locator(SCROLLER).evaluate((el) => {
      el.scrollTop = 160;
    });
    await page.getByTestId('review-open').click();
    await expect(page.getByTestId('review')).toBeVisible();
    const parked = await scrollTop(page);
    expect(parked).toBeGreaterThan(100);
    await expect(page.getByText('Pickup day')).toBeVisible();
    await expectOrderAction(page, 'order-and-generate');
    const sheet = page.getByTestId('review-scroll');
    const before = await sheet.evaluate((el) => el.scrollTop);
    await swipeSheet(page, sheet);
    expect(await sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(before + 20);
    expect(await scrollTop(page)).toBe(parked);
    await sheet.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const last = page.getByTestId('review-line').last();
    await expect(last).toContainText('Product 30');
    const lastBox = (await last.boundingBox())!;
    const foot = (await page.getByTestId('review-foot').boundingBox())!;
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(foot.y + 1);
  });
}

/** The action is fully on screen, above the tab bar, and the hit target is the button. */
async function expectOrderAction(page: Page, testId: string) {
  const button = page.getByTestId(testId);
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  const box = (await button.boundingBox())!;
  const vh = page.viewportSize()!.height;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(vh + 1);
  const bar = (await page.locator('nav.tabbar').boundingBox())!;
  const foot = (await page.getByTestId('review-foot').boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
  expect(foot.y + foot.height).toBeLessThanOrEqual(bar.y + 1);
  const hit = await page.evaluate(
    ({ x, y, id }) => {
      const el = document.elementFromPoint(x, y);
      return el?.closest(`[data-testid="${id}"]`) != null;
    },
    { x: box.x + box.width / 2, y: box.y + box.height / 2, id: testId },
  );
  expect(hit).toBe(true);
  await button.click({ trial: true });
}
