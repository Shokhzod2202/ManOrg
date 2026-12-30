import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/** Decided 2026-12-29 (owner, issue 167): a store and the supplier with access write to each other. */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-access-chat');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];

async function mockChat(page: Page, partnerId: string, partnerName: string, where: object) {
  const items = [
    {
      id: 'm-1',
      mine: false,
      senderName: 'Aziz',
      body: 'The rice comes on Thursday.',
      imageUrl: null,
      createdAt: '2026-12-29T01:00:00Z',
    },
  ];
  await page.route('**/api/v1/market/chats', (route) =>
    json(route, {
      items: [
        {
          partnerId,
          partnerName,
          unread: 1,
          manualSupplierId: null,
          sharedListId: null,
          ...where,
          last: { body: items[0]!.body, photo: false, mine: false, createdAt: items[0]!.createdAt },
        },
      ],
    }),
  );
  await page.route(`**/api/v1/market/partners/${partnerId}/messages**`, (route) => {
    const r = route.request();
    if (r.url().endsWith('/read')) return json(route, { ok: true });
    if (r.method() === 'POST') {
      const m = {
        id: `m-${items.length + 1}`,
        mine: true,
        senderName: 'Me',
        body: (r.postDataJSON() as { body: string }).body,
        imageUrl: null,
        createdAt: '2026-12-29T01:05:00Z',
      };
      items.push(m);
      return json(route, m, 201);
    }
    return json(route, { items, hasOlder: false, lastReadAt: null });
  });
}

async function mockSupplier(page: Page, status: 'active' | null) {
  await page.route('**/api/v1/market/custom-suppliers/own-1', (route) =>
    json(route, {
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
    }),
  );
  await page.route('**/api/v1/market/custom-suppliers/own-1/access', (route) =>
    json(route, {
      access: status && {
        id: 'a-1',
        status,
        organization: { id: 'd-9', name: 'Global Service Co.' },
      },
    }),
  );
}

for (const [theme, width, height] of LOOKS)
  test(`the store writes to its supplier (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    await mockSupplier(page, 'active');
    await mockChat(page, 'd-9', 'Global Service Co.', { manualSupplierId: 'own-1' });
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1/order');
    const tab = page.getByRole('tab', { name: /Chat/ });
    await expect(tab.locator('.tab-badge')).toHaveText('1');
    // Every tab is on the screen, also on the narrowest phone.
    for (const t of await page.locator('nav.tabs [role=tab]').all())
      await expect(t).toBeInViewport({ ratio: 1 });
    await tab.click();
    await expect(page.getByText('The rice comes on Thursday.')).toBeVisible();
    await page.getByRole('textbox').last().fill('Thank you!');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Thank you!')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/store-${theme}-${width}.png` });
  });

test('no Chat tab while nobody looks after the page', async ({ page }) => {
  await mockStore(page);
  await mockSupplier(page, null);
  await page.goto('/app/suppliers/own/own-1/order?tab=chat');
  await expect(page.getByRole('tab', { name: 'Order' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: /Chat/ })).toHaveCount(0);
});

test('the supplier opens it from Today', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  await mockStore(page, { orgType: 'distributor' });
  await page.route('**/api/v1/market/shared-lists/a-1', (route) =>
    json(route, {
      id: 'a-1',
      status: 'active',
      store: { id: 's-9', name: 'Shohona Halal Mart' },
      supplierName: 'Global Service',
      archived: false,
      itemCount: 0,
      openOrders: 0,
      offeredAt: '2026-12-29T00:00:00Z',
      items: [],
      orders: [],
    }),
  );
  await mockChat(page, 's-9', 'Shohona Halal Mart', { sharedListId: 'a-1' });
  await page.goto('/app');
  await page.getByTestId('today-chat').click();
  await page.getByTestId('chat-panel').getByText('Shohona Halal Mart').click();
  await expect(page).toHaveURL(/\/app\/customers\/shared\/a-1\?tab=chat/);
  await expect(page.getByText('The rice comes on Thursday.')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/supplier-modern-390.png` });
});
