import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-22 (owner): a store admin disconnects a supplier from its settings (2026-12-29); it
 * then shows under Find suppliers → Disconnected, and opens read-only for old records.
 */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-disconnect');
const ORG = {
  id: 'sup-1',
  name: 'Assory Group',
  type: 'distributor',
  typeLabel: 'Distributor',
  phone: null,
  address: null,
  logoUrl: null,
};
const PAST = { linkId: 'link-1', organization: ORG, disconnectedAt: '2026-12-22T05:00:00.000Z' };

async function mock(page: Page, connected: boolean, posts: string[]) {
  const json = (route: { fulfill: (o: object) => Promise<void> }, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  let gone = !connected;
  await page.route('**/api/v1/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
    if (route.request().method() === 'POST' && path.endsWith('/disconnect')) {
      posts.push(path);
      gone = true;
      return json(route, {
        linkId: 'link-1',
        status: 'disconnected',
        disconnectedAt: PAST.disconnectedAt,
      });
    }
    if (path === '/market/suppliers')
      return json(route, {
        items: gone
          ? []
          : [
              {
                linkId: 'link-1',
                status: 'approved',
                organization: ORG,
                tier: null,
                terms: {
                  deliveryWeekdays: [1, 2, 3],
                  cutoffDaysBefore: 1,
                  cutoffTime: '20:00',
                  minOrderValue: null,
                },
                nextDeliveryDays: [],
                autoStockIn: false,
              },
            ],
        nextCursor: null,
      });
    if (path === '/market/suppliers/disconnected')
      return json(route, { items: gone ? [PAST] : [] });
    if (path.endsWith('/catalog')) return json(route, { items: [], promotions: [] });
    if (path === '/market/custom-suppliers') return json(route, { items: [] });
    if (path === '/market/directory') return json(route, { items: [], nextCursor: null });
    if (path === '/market/chats') return json(route, { items: [] });
    if (path === '/orders' || path.startsWith('/finance/deliveries') || path === '/payments')
      return json(route, { items: [], nextCursor: null });
    return route.fallback();
  });
}

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`disconnect a supplier, then see it under Find suppliers (${theme})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    const posts: string[] = [];
    await mockStore(page, { theme });
    await mock(page, true, posts);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/distributors/sup-1/settings');
    await expect(page.getByRole('heading', { name: 'Assory Group', level: 1 })).toBeVisible();
    await page.getByTestId('disconnect-supplier').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('Disconnect Assory Group?');
    await page.screenshot({ path: resolve(SHOTS, `confirm-${theme}.png`) });
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Disconnect' }).click();
    await expect(page).toHaveURL(/\/app\/suppliers\?disconnected=1/);
    expect(posts).toEqual(['/market/suppliers/sup-1/disconnect']);
    const past = page.getByTestId('past-suppliers');
    await expect(past.getByTestId('past-supplier')).toContainText('Assory Group');
    await past.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(SHOTS, `find-${theme}.png`) });

    await past.getByRole('link', { name: 'Old invoices and payments' }).click();
    await expect(page.getByTestId('supplier-disconnected')).toContainText('Connect again');
    await expect(page.getByRole('tab', { name: 'Order', exact: true })).toHaveCount(0);
    await page.screenshot({ path: resolve(SHOTS, `past-${theme}.png`) });
  });
}
