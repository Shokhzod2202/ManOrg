import { expect, type Page, type Route, test } from '@playwright/test';
import { mockStore, seoulDay } from './mock-api';

/** The distributor's order: process it, confirm it with a changed amount, complete the delivery. */
type Sent = { method: string; path: string; body: unknown };

async function open(page: Page, state: object): Promise<Sent[]> {
  await mockStore(page, { orgType: 'distributor' });
  const sent: Sent[] = [];
  let order = {
    id: 'o1',
    provider: { id: 'org-e2e', name: 'Haydar Wholesale' },
    contractor: { id: 'st1', name: 'Example Mart' },
    deliveryDate: seoulDay(1),
    status: 'placed',
    version: 3,
    lines: [
      { productId: 'rice', productName: 'Basmati rice 5 kg', quantity: 12 },
      { productId: 'oil', productName: 'Sunflower oil 1 L', quantity: 6 },
    ],
    value: { kind: 'estimate', amount: 90_000 },
    ...state,
  };
  await page.route('**/api/v1/{orders,deliveries}**', handle);
  await page.route('**/api/v1/{orders,deliveries}/**', handle);
  async function handle(route: Route) {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/api\/v1/, '');
    const json = (body: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() !== 'GET') {
      sent.push({ method: req.method(), path, body: req.postDataJSON() });
      if (path.endsWith('/process')) order = { ...order, processingAt: 'x' } as typeof order;
      return json(path.startsWith('/deliveries') ? { id: 'd1' } : order);
    }
    if (path === '/orders') return json({ items: [order] });
    if (path === '/orders/o1') return json(order);
    return json({ items: [] });
  }
  return sent;
}

for (const size of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
]) {
  test.describe(`a distributor's order at ${size.width}`, () => {
    test.use({ viewport: size });

    test('a new order is processed from the list and opens', async ({ page }) => {
      const sent = await open(page, {});
      await page.goto('/app/orders');
      await page.getByTestId('process-order').click();
      await expect(page.getByTestId('order-next')).toHaveText('Check and confirm');
      expect(sent.map((s) => s.path)).toEqual(['/orders/o1/process']);
    });

    test('completing the delivery sends every amount as ordered, after Yes', async ({ page }) => {
      const sent = await open(page, { processingAt: 'x', confirmedAt: 'x' });
      await page.goto('/app/orders/o1');
      await page.getByTestId('complete-delivery').click();
      expect(sent).toEqual([]);
      await page.getByTestId('complete-delivery-yes').click();
      await expect.poll(() => sent.length).toBe(2);
      expect(sent[0]).toEqual({
        method: 'PUT',
        path: `/deliveries/st1/${seoulDay(1)}`,
        body: {
          lines: [
            { productId: 'rice', deliveredQuantity: 12 },
            { productId: 'oil', deliveredQuantity: 6 },
          ],
        },
      });
      expect(sent[1]!.path).toBe('/deliveries/d1/complete');
    });

    test('a finished order offers no next step', async ({ page }) => {
      await open(page, { processingAt: 'x', delivery: { id: 'd1', status: 'completed' } });
      await page.goto('/app/orders/o1');
      await expect(page.getByTestId('order-steps')).toBeVisible();
      await expect(page.getByTestId('order-next')).toHaveCount(0);
      await expect(page.getByTestId('complete-delivery')).toHaveCount(0);
    });
  });
}
