import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, type Theme } from './mock-api';

/** Roadmap "Store AI for shoppers": the store answers what its clients asked it to bring in. */
const SHOTS = resolve(process.cwd(), '../../docs/ask-the-store');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];

async function open(page: Page, theme: Theme, role: 'admin' | 'employee' = 'admin') {
  const wanted = (id: string, text: string, clients: number, inStock: boolean) => ({
    ids: [id],
    text,
    productId: null,
    inStock,
    clients,
    firstAskedAt: '2026-12-26T01:00:00Z',
    status: 'open',
    note: null as string | null,
    answeredAt: null as string | null,
  });
  const items = [
    wanted('w1', 'Jasmine rice 5 kg', 4, false),
    wanted('w2', 'Medjool dates 1 kg', 2, true),
  ];
  let enabled = true;
  await mockStore(page, { theme, role });
  await page.route('**/api/v1/checkout/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1\/checkout/, '');
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/summary')
      return json({
        waiting: 0,
        notChecked: 0,
        ready: true,
        refundRequests: 0,
        unreadMessages: 0,
        ask: enabled,
        itemRequests: items.filter((i) => i.status === 'open').length,
      });
    if (path === '/item-requests/switch') {
      enabled = (route.request().postDataJSON() as { enabled: boolean }).enabled;
      return json({ enabled });
    }
    if (path === '/item-requests/answer') {
      const b = route.request().postDataJSON() as { ids: string[]; status: string; note?: string };
      for (const i of items.filter((x) => b.ids.includes(x.ids[0]!))) {
        i.status = b.status;
        i.note = b.note ?? null;
        i.answeredAt = '2026-12-30T03:00:00Z';
      }
      return json({ answered: b.ids.length });
    }
    if (path === '/item-requests')
      return json({
        enabled,
        items: items.filter(
          (i) => (i.status === 'open') === (url.searchParams.get('filter') === 'open'),
        ),
      });
    return json({
      items: [],
      purchases: [],
      couponOrders: [],
      notChecked: { purchases: [], couponOrders: [] },
      open: { toGlance: 0, onHold: 0 },
    });
  });
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`what clients asked for (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, theme);
    await page.goto('/app/checkout');
    await page.getByTestId('co-need-wanted').click();
    const cards = page.getByTestId('wanted-item');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText('4 clients');
    await expect(cards.last()).toContainText('This is in stock now.');
    await page.waitForTimeout(300);
    await page.screenshot({ path: resolve(SHOTS, `store-${theme}-${width}.png`) });
    await cards.last().getByTestId('wanted-arrived').click();
    await expect(cards).toHaveCount(1);
    await cards.first().getByTestId('wanted-decline').click();
    await cards.first().getByTestId('wanted-reason').fill('We sell basmati');
    await cards.first().getByRole('button', { name: 'Decline' }).click();
    await expect(cards).toHaveCount(0);
    await page.getByTestId('wanted-done').click();
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText('We sell basmati');
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test('staff answer, and only an admin turns asking on or off', async ({ page }) => {
  await open(page, 'modern', 'employee');
  await page.goto('/app/checkout?tab=clients&sub=wanted');
  await expect(page.getByTestId('ask-switch')).toBeDisabled();
  await expect(page.getByTestId('wanted-arrived').first()).toBeEnabled();
});
