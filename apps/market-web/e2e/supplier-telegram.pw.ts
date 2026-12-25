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
          items: connected
            ? [{ id: 'c1', title: 'KB orders', topic: true, locale: 'en', version: 1 }]
            : [],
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

/** Decided 2026-12-26 (owner): each connected group has its own language. */
for (const [theme, width, height] of [
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
  ['modern', 360, 640],
] as const) {
  test(`chooses the language of each group (${theme}, ${width})`, async ({ page }) => {
    await mockStore(page, { theme });
    const chats = [
      { id: 'c1', title: 'Kolbasa', topic: false, locale: 'en', version: 1 },
      { id: 'c2', title: 'KB Korea', topic: true, locale: 'ko', version: 4 },
    ];
    const sent: unknown[] = [];
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      if (path === '/market/custom-suppliers/own-1') return json(route, SUPPLIER);
      if (path === '/market/custom-suppliers/own-1/orders') return json(route, { items: [] });
      if (path === '/market/custom-suppliers/own-1/telegram')
        return json(route, { available: true, botUsername: 'Haydar_store_bot', items: chats });
      if (path === '/market/custom-suppliers/own-1/telegram/c1') {
        const body = route.request().postDataJSON() as { version: number; locale: string };
        sent.push([route.request().method(), body]);
        chats[0] = { ...chats[0]!, locale: body.locale, version: body.version + 1 };
        return json(route, { id: 'c1', locale: body.locale, version: body.version + 1 });
      }
      if (path === '/market/custom-suppliers/own-1/telegram/codes') {
        sent.push([route.request().method(), route.request().postDataJSON()]);
        return json(route, {
          command: '/connect@Haydar_store_bot AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
          addToGroupUrl: 'https://t.me/Haydar_store_bot?startgroup=AbCd',
          expiresAt: '2026-12-26T15:00:00Z',
        });
      }
      return route.fallback();
    });
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1');
    const card = page.getByTestId('supplier-telegram');
    const pickers = card.getByTestId('supplier-telegram-language');
    await expect(pickers).toHaveCount(2);
    await expect(pickers.nth(1)).toHaveValue('ko');
    await pickers.first().selectOption('ru');
    await expect(card.getByRole('status')).toContainText('Русский');
    await expect(pickers.first()).toHaveValue('ru');
    // The other group keeps its own; a new group starts with the last one's language.
    await expect(pickers.nth(1)).toHaveValue('ko');
    await expect(card.getByTestId('supplier-telegram-new-language')).toHaveValue('ru');
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    mkdirSync(DIR, { recursive: true });
    await page.screenshot({ path: join(DIR, `language-${theme}-${width}.png`) });
    // Nothing is wider than the screen, and the pickers are easy to tap.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    expect((await pickers.first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await card.getByTestId('supplier-telegram-new-language').selectOption('uz');
    await card.getByTestId('supplier-telegram-connect').click();
    await expect(card.getByTestId('supplier-telegram-code')).toBeVisible();
    expect(sent).toEqual([
      ['PATCH', { version: 1, locale: 'ru' }],
      ['POST', { locale: 'uz' }],
    ]);
  });
}

test('the order link opens in the group’s language, and the reader’s own choice wins', async ({
  page,
}) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.goto('/o/abc?lang=ru');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  // Not saved: a group changed to Korean later opens in Korean.
  await page.goto('/o/abc?lang=ko');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await page.goto('/o/abc?lang=xx');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.evaluate(() => window.localStorage.setItem('haydar.store.locale', 'uz'));
  await page.goto('/o/abc?lang=ru');
  await expect(page.locator('html')).toHaveAttribute('lang', 'uz');
});
