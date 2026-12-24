import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-24 (owner, decision 2): a client's page lists the bank names the store
 * remembers for them, each with Forget.
 */
const DIR = join(__dirname, '../../../docs/client-bank-names');
mkdirSync(DIR, { recursive: true });
const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});
const USER = '44444444-4444-4444-8444-444444444444';
const NAME_ID = '55555555-5555-4555-8555-555555555555';

for (const theme of THEMES) {
  test(`client page: bank names we know, and Forget (${theme})`, async ({ page }) => {
    let forgotten = false;
    const posts: string[] = [];
    await mockStore(page, { theme });
    await page.route('**/api/v1/checkout/clients**', async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'POST') {
        posts.push(url.pathname);
        forgotten = true;
        return route.fulfill(json({ ok: true }));
      }
      if (url.pathname.endsWith('/checkout/clients'))
        return route.fulfill(
          json({
            clients: [
              {
                userId: USER,
                name: 'Tashtemirov Javohir',
                phone: '+821012345678',
                joinedAt: '2026-12-01T00:00:00Z',
                left: false,
                lastPurchaseAt: '2026-12-24T04:10:00Z',
                purchases: 4,
                totalSpent: 26000,
                couponBalance: 5000,
              },
            ],
          }),
        );
      return route.fulfill(
        json({
          client: { couponBalance: 5000, points: 120 },
          bankNames: forgotten
            ? []
            : [
                {
                  id: NAME_ID,
                  name: 'TASHTEMIRO',
                  createdAt: '2026-12-24T08:19:00Z',
                  createdBy: 'Shokhzod',
                },
              ],
          pointHistory: [],
          purchases: [],
          couponHistory: [],
        }),
      );
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app/checkout?tab=clients');
    await page.getByTestId('client-row').first().locator('button').first().click();
    const card = page.getByTestId('client-bank-names');
    await expect(card.getByTestId('client-bank-name')).toContainText('TASHTEMIRO');
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: join(DIR, `known-${theme}.png`) });
    await card.getByTestId('forget-bank-name').click();
    await expect(card.getByTestId('client-bank-name')).toHaveCount(0);
    expect(posts).toEqual([`/api/v1/checkout/clients/${USER}/bank-names/${NAME_ID}/forget`]);
    await expect(card).toContainText('None yet');
  });
}
