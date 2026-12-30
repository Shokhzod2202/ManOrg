import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, type Theme } from './mock-api';

/** Decided 2026-12-29 (owner, issue 167): prompts for tax invoices, payments and supplier details. */
const SHOTS = resolve(process.cwd(), '../../docs/supplier-ai-prompts');
const json = (route: Route, body: unknown) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const openCard = async (page: Page, id: string) => {
  const card = page.getByTestId(id);
  await card.locator('summary').click();
  await expect(card.locator('textarea')).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  return card;
};

for (const [theme, width, height] of LOOKS)
  test(`the prompts are on their screens (${theme}, ${width})`, async ({ page }) => {
    mkdirSync(SHOTS, { recursive: true });
    await mockStore(page, { theme });
    await page.route('**/api/v1/market/tax-invoices?**', (route) => {
      const q = new URL(route.request().url()).searchParams;
      const totals = { paid: 0, invoiced: 0, supplyAmount: 0, vat: 0, difference: 0 };
      return json(route, { from: q.get('from'), to: q.get('to'), totals, items: [] });
    });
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
    await page.route('**/api/v1/market/custom-suppliers/own-1/documents', (route) =>
      json(route, {
        details: {
          businessNumber: null,
          representative: null,
          address: null,
          phone: null,
          invoiceEmail: null,
        },
        documents: [],
        version: 1,
      }),
    );
    await page.setViewportSize({ width, height });
    await page.goto('/app/tax-invoices');
    const tax = await openCard(page, 'tax-invoices-prompt');
    // The dates on the screen are the dates in the prompt.
    await expect(tax.locator('textarea')).toHaveValue(/with from \d{4}-\d\d-\d\d and to \d{4}-/);
    await page.screenshot({ path: `${SHOTS}/tax-${theme}-${width}.png` });

    await page.goto('/app/suppliers/own/own-1/order?tab=documents');
    const details = await openCard(page, 'supplier-details-prompt');
    await expect(details.locator('textarea')).toHaveValue(/Manual supplier "Global Service"/);
    await page.screenshot({ path: `${SHOTS}/details-${theme}-${width}.png` });
  });
