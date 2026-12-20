import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore } from './mock-api';

/**
 * Decided 2026-12-20 (owner): Stock → Count takes an expiry date per counted row, shows the
 * difference, and books what is missing as a write-off (a loss) or a sale before the count.
 */
const DIR = join(__dirname, '../../../docs/stock-count');

test('Count: 11 counted of 15, with a date, books 4 as written off then saves the count', async ({
  page,
}) => {
  mkdirSync(DIR, { recursive: true });
  await mockStore(page, { theme: 'modern' });
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  const calls: { path: string; body: unknown }[] = [];
  const stock = {
    items: [
      {
        productId: 'p-omega',
        name: 'Omega',
        productCode: null,
        onHand: 15,
        needsCount: false,
        nearestExpiry: null,
        expired: false,
        lots: [],
      },
      {
        productId: 'p-bread',
        name: 'Bread',
        productCode: null,
        onHand: 3,
        needsCount: false,
        nearestExpiry: null,
        expired: false,
        lots: [],
      },
    ],
    nextCursor: null,
  };
  await page.route('**/api/v1/market/stock**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'POST') {
      calls.push({ path, body: route.request().postDataJSON() });
      if (path.endsWith('/market/stock/count'))
        return route.fulfill(json({ id: 'c1', status: 'approved', counted: 1, differences: 1 }));
      return route.fulfill(json({ recorded: 1 }));
    }
    if (path.endsWith('/market/stock')) return route.fulfill(json(stock));
    return route.fallback();
  });
  await page.goto('/app/inventory?view=count');
  const row = page.getByTestId('count-Omega');
  await row.getByLabel('Counted Omega').fill('11');
  await expect(row).toContainText('difference -4');
  await row.getByTestId('count-date').fill('2027-06-01');
  await expect(row.getByTestId('count-settle-note')).toHaveText(
    'Not booked: the count only corrects stock.',
  );
  await row.getByTestId('count-settle-waste').click();
  await expect(row.getByTestId('count-settle-note')).toHaveText('4 will be written off as a loss.');
  // A higher count has no Write off or Sold.
  const bread = page.getByTestId('count-Bread');
  await bread.getByLabel('Counted Bread').fill('5');
  await expect(bread.getByTestId('count-settle-waste')).toHaveCount(0);
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(DIR, 'count-row.png') });

  await page.getByRole('button', { name: 'Save count' }).click();
  await expect(page.getByText('Saved. Stock now matches your count.')).toBeVisible();
  expect(calls).toEqual([
    {
      path: '/api/v1/market/stock/out',
      body: { kind: 'waste', lines: [{ productId: 'p-omega', quantity: 4 }] },
    },
    {
      path: '/api/v1/market/stock/count',
      body: {
        lines: [
          { productId: 'p-omega', counted: 11, expiresOn: '2027-06-01' },
          { productId: 'p-bread', counted: 5 },
        ],
      },
    },
  ]);
});
