import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, THEMES, type Theme } from './mock-api';

const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots';

const LOTS = Array.from({ length: 12 }, (_, i) => ({
  id: `lot-${i}`,
  quantity: i === 0 ? -1 : i,
  expiresOn: i === 0 ? null : `2027-${String(i).padStart(2, '0')}-15`,
  lotCode: null,
  location: { id: 'loc-1', name: 'Main' },
}));

async function openRice(page: Page, theme: Theme) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockStore(page, { theme });
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.route('**/api/v1/market/barcodes/**', (route) =>
    route.fulfill(
      json({
        unitsPerScan: 1,
        needsCount: true,
        scale: null,
        product: {
          id: 'p1',
          name: 'Basmati rice 5 kg',
          productCode: 'RICE-5',
          halalStatus: 'halal',
        },
      }),
    ),
  );
  await page.route('**/api/v1/market/stock?*', (route) =>
    route.fulfill(
      json({
        items: [
          {
            productId: 'p1',
            name: 'Basmati rice 5 kg',
            productCode: 'RICE-5',
            onHand: LOTS.reduce((s, l) => s + l.quantity, 0),
            needsCount: true,
            nearestExpiry: '2027-01-15',
            expired: false,
            lots: LOTS,
          },
        ],
        nextCursor: null,
      }),
    ),
  );
  await page.goto('/app/scan');
  await page.getByLabel('Barcode').fill('8801111222333');
  await page.getByRole('button', { name: 'Find' }).click();
  const card = page.getByTestId('scan-result');
  await expect(card.getByRole('heading', { name: 'Basmati rice 5 kg' })).toBeVisible();
  return { card, errors };
}

async function scrollEnd(page: Page) {
  await page.locator(SCROLLER).evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
}

/** The bottom of the locator sits on or above the tab bar. */
async function expectAboveNav(page: Page, locator: ReturnType<Page['locator']>) {
  await expect(locator).toBeVisible();
  const bar = (await page.locator('nav.tabbar').boundingBox())!;
  const box = (await locator.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
}

for (const theme of THEMES) {
  test(`Scan card actions, history and Log Count expiry (${theme})`, async ({ page }) => {
    const { card, errors } = await openRice(page, theme);
    await expect(card.getByTestId('needs-count')).toHaveText('Needs count');

    // Read together: the card may still be scrolling into view between separate reads.
    const [receive, count, waste, sale] = await card.getByTestId('scan-moves').evaluate((el) =>
      ['receive', 'count', 'waste', 'sale'].map((m) => {
        const r = el.querySelector(`[data-testid=scan-move-${m}]`)!.getBoundingClientRect();
        return { x: r.x, y: r.y };
      }),
    );
    expect(receive.x).toBeLessThan(count.x);
    expect(waste.x).toBeLessThan(sale.x);
    expect(Math.abs(receive.y - count.y)).toBeLessThan(4);
    expect(Math.abs(waste.y - sale.y)).toBeLessThan(4);
    expect(receive.y).toBeLessThan(waste.y);

    const history = card.getByTestId('scan-history');
    await expect(history).toHaveAttribute('aria-expanded', 'false');
    await expect(history).toHaveText('History (12)');
    await expect(card.getByTestId('scan-history-list')).toHaveCount(0);

    await scrollEnd(page);
    await expectAboveNav(page, history);
    await page.screenshot({ path: `${SHOTS}/${theme}-collapsed.png`, scale: 'css' });

    await history.click();
    await expect(history).toHaveAttribute('aria-expanded', 'true');
    await expect(card.getByTestId('scan-history-list').getByText('No expiry date')).toBeVisible();
    await scrollEnd(page);
    const lastRow = card.getByTestId('scan-history-list').locator('.list-row').last();
    await expectAboveNav(page, lastRow);
    await page.screenshot({ path: `${SHOTS}/${theme}-history.png`, scale: 'css' });

    await history.click();
    await expect(history).toHaveAttribute('aria-expanded', 'false');
    await card.getByTestId('scan-move-count').click();
    const form = card.getByTestId('scan-move-form');
    await expect(form.getByText('Counted', { exact: true })).toBeVisible();
    await expect(
      form.getByRole('textbox', { name: 'Expiry date (optional)', exact: true }),
    ).toBeVisible();
    await expect(card.getByTestId('scan-no-expiry')).toHaveText(
      'Sets the total on hand, every batch.',
    );
    await scrollEnd(page);
    await expectAboveNav(page, form.getByRole('button', { name: 'Save' }));
    await expectAboveNav(page, history);
    await page.screenshot({ path: `${SHOTS}/${theme}-log-count.png`, scale: 'css' });
    expect(errors).toEqual([]);
  });
}
