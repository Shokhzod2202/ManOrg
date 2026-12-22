import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Route } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-22 (owner): a store connects the Telegram group or topic it shares with a Manual
 * supplier; the store bot posts each order there.
 */
const DIR = join(__dirname, '../../../docs/supplier-telegram');
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

const SUPPLIER = {
  id: 'own-1',
  name: 'KB Halal',
  phone: null,
  note: null,
  archived: false,
  mergedInto: null,
  version: 1,
  items: [
    {
      id: 'item-1',
      name: 'Basmati rice 5 kg',
      barcode: null,
      imageUrl: null,
      unit: 'box',
      unitsPerBox: 4,
      price: 52000,
      archived: false,
    },
  ],
};

for (const theme of ['modern', 'classic', 'warm', 'night'] as const satisfies readonly Theme[]) {
  test(`connects a Telegram group to a Manual supplier (${theme})`, async ({ page }) => {
    await mockStore(page, { theme });
    let connected = false;
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      if (path === '/market/custom-suppliers/own-1') return json(route, SUPPLIER);
      if (path === '/market/custom-suppliers/own-1/orders') return json(route, { items: [] });
      if (path === '/market/custom-suppliers/own-1/telegram')
        return json(route, {
          available: true,
          botUsername: 'Haydar_store_bot',
          items: connected ? [{ id: 'c1', title: 'KB orders', topic: true }] : [],
        });
      if (path === '/market/custom-suppliers/own-1/telegram/codes')
        return json(route, {
          command: '/connect@Haydar_store_bot AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
          addToGroupUrl: 'https://t.me/Haydar_store_bot?startgroup=AbCd',
          expiresAt: '2026-12-22T15:00:00Z',
        });
      return route.fallback();
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/suppliers/own/own-1');
    const card = page.getByTestId('supplier-telegram');
    await expect(card).toBeVisible();
    await card.getByTestId('supplier-telegram-connect').click();
    await expect(card.getByTestId('supplier-telegram-code')).toContainText('/connect@');
    mkdirSync(DIR, { recursive: true });
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `code-${theme}.png`) });
    connected = true;
    await card.getByRole('button', { name: 'I sent it' }).click();
    await expect(card.getByTestId('supplier-telegram-chat')).toContainText('KB orders');
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(DIR, `connected-${theme}.png`) });
    // The 66px tab bar stays.
    await expect(page.locator('nav.tabbar')).toBeVisible();
  });
}
