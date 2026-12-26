import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-26 (owner): a store gives a Manual supplier a logo on its page; the Suppliers list
 * shows it in the same round cutout as connected suppliers' logos.
 */
const DIR = join(__dirname, '../../../docs/manual-supplier-logo');
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const LOGO =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#0f7a4d"/><text x="32" y="41" font-size="26" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="#fff">HB</text></svg>',
  );

for (const [theme, width, height] of [
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
  ['modern', 360, 640],
] as const satisfies readonly (readonly [Theme, number, number])[]) {
  test(`a Manual supplier's logo (${theme}, ${width})`, async ({ page }) => {
    await mockStore(page, { theme });
    let logoUrl: string | null = null;
    let version = 1;
    const calls: string[] = [];
    const own = () => ({
      id: 'own-1',
      name: 'Halal Baraka (Kalbasa)',
      logoUrl,
      phone: null,
      note: null,
      archived: false,
      mergedInto: null,
      autoStockIn: false,
      public: false,
      itemCount: 35,
      version,
    });
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^.*\/api\/v1/, '');
      const method = route.request().method();
      if (path === '/market/custom-suppliers/own-1/logo') {
        calls.push(method);
        logoUrl = method === 'POST' ? LOGO : null;
        version += 1;
        return json(route, own());
      }
      if (path === '/market/custom-suppliers/own-1') {
        if (method === 'PATCH') calls.push(`PATCH ${route.request().headers()['if-match']}`);
        return json(route, { ...own(), items: [] });
      }
      if (path === '/market/custom-suppliers/own-1/orders') return json(route, { items: [] });
      if (path === '/market/custom-suppliers')
        return json(route, {
          items: [own(), { ...own(), id: 'own-2', name: 'KB Halal', logoUrl: null, itemCount: 1 }],
        });
      return route.fallback();
    });
    mkdirSync(DIR, { recursive: true });
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1');
    await expect(page.getByRole('heading', { name: 'Halal Baraka (Kalbasa)' })).toBeVisible();
    await expect(page.getByTestId('supplier-logo')).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit details' }).click();
    // A name typed before the logo is chosen is not lost.
    await page.getByLabel('Phone (optional)').fill('010-1111-2222');
    await page.getByTestId('logo-file').setInputFiles({
      name: 'logo.png',
      mimeType: 'image/png',
      buffer: Buffer.from('png'),
    });
    await expect(page.getByTestId('supplier-logo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove logo' })).toBeVisible();
    await expect(page.getByLabel('Phone (optional)')).toHaveValue('010-1111-2222');
    await page.screenshot({ path: join(DIR, `page-${theme}-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    // Saving the form uses the version the upload returned.
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit details' })).toBeVisible();
    expect(calls).toEqual(['POST', 'PATCH "2"']);

    await page.goto('/app/distributors');
    const rows = page.getByTestId('manual-supplier');
    await expect(rows.nth(0).getByTestId('supplier-logo')).toBeVisible();
    // Without a logo the shop icon stays.
    await expect(rows.nth(1).getByTestId('supplier-logo')).toHaveCount(0);
    await rows.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: join(DIR, `list-${theme}-${width}.png`) });

    await page.goto('/app/suppliers/own/own-1');
    await page.getByRole('button', { name: 'Edit details' }).click();
    await page.getByRole('button', { name: 'Remove logo' }).click();
    await expect(page.getByTestId('supplier-logo')).toHaveCount(0);
  });
}
