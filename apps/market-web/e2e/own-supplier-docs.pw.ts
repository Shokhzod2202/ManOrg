import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/**
 * Decided 2026-12-29 (owner, issue 167): a Manual supplier's business details and documents, on
 * its Documents tab.
 */
const SHOTS = resolve(process.cwd(), '../../docs/manual-supplier-documents');
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function mock(page: Page) {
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
  const s = {
    details: {
      businessNumber: '000-00-00000',
      representative: null,
      address: null,
      phone: supplier.phone,
      invoiceEmail: null,
    } as Record<string, string | null>,
    documents: [
      {
        id: 'doc-1',
        kind: 'business_registration',
        title: 'Business registration',
        validUntil: null,
        fileUrl: '/a.pdf',
        fileType: 'pdf',
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ] as Record<string, unknown>[],
    version: 1,
  };
  await page.route('**/api/v1/**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    const at = '/market/custom-suppliers/own-1';
    if (path === at) return json(route, supplier);
    if (path === '/market/order-drafts') return json(route, { items: [] });
    if (path === `${at}/details`) {
      Object.assign(s.details, req.postDataJSON());
      s.version++;
      return json(route, s);
    }
    if (path === `${at}/documents` && req.method() === 'GET') return json(route, s);
    if (path === `${at}/documents`) {
      const field = (n: string) =>
        new RegExp(`name="${n}"\\r\\n\\r\\n([^\\r]*)`).exec(req.postData() ?? '')?.[1] ?? null;
      const d = {
        id: 'doc-2',
        kind: field('kind'),
        title: field('title'),
        validUntil: field('validUntil'),
        fileUrl: '/b.png',
        fileType: 'image',
        createdAt: '2026-12-29T00:00:00.000Z',
      };
      s.documents.push(d);
      return json(route, d, 201);
    }
    if (path.endsWith('/remove')) {
      s.documents = s.documents.filter((d) => !path.includes(String(d.id)));
      return json(route, { ok: true });
    }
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
  test(`a Manual supplier's documents (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    const shot = (name: string) =>
      page.screenshot({ path: resolve(SHOTS, `${name}-${theme}-${width}.png`) });
    // A Manager keeps these too.
    await mockStore(page, { theme, role: width === 360 ? 'manager' : 'admin' });
    const s = await mock(page);
    await page.setViewportSize({ width, height });
    await page.goto('/app/suppliers/own/own-1/order');
    await page.getByRole('tab', { name: 'Documents' }).click();
    await expect(page.getByTestId('own-details')).toContainText('000-00-00000');
    await expect(page.getByTestId('document')).toHaveCount(1);
    await shot('tab');

    await page.getByTestId('own-details').getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Representative').fill('Hong Gildong');
    await page.getByTestId('own-details-form').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByTestId('own-details')).toContainText('Hong Gildong');
    expect(s.details.businessNumber).toBe('000-00-00000');

    await page.getByRole('button', { name: 'Add document' }).click();
    const form = page.getByTestId('own-doc-form');
    await expect(form.getByLabel('Title')).toHaveValue('Halal certificate');
    await expect(form.getByRole('button', { name: 'Save document' })).toBeDisabled();
    await form
      .locator('input[type=file]')
      .setInputFiles({ name: 'halal.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await form.scrollIntoViewIfNeeded();
    await shot('add');
    await form.getByRole('button', { name: 'Save document' }).click();
    const added = page.getByTestId('document').filter({ hasText: 'Halal certificate' });
    await expect(added).toBeVisible();

    await added.getByRole('button', { name: 'Remove' }).click();
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByTestId('document')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
