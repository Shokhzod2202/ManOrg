import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { mockStore, SCROLLER, seoulDay, type Theme } from './mock-api';

/** Decided 2026-12-30: a day's deliveries in the order to drive them. */
const SHOTS = resolve(process.cwd(), '../../docs/delivery-route');
const LOOKS = [
  ['modern', 360, 640],
  ['modern', 390, 844],
  ['classic', 390, 844],
  ['warm', 390, 844],
  ['night', 390, 844],
] as const satisfies readonly (readonly [Theme, number, number])[];
const stop = (n: number, name: string, latitude: number, longitude: number, more = {}) => ({
  orderId: `o-${n}`,
  date: seoulDay(0),
  store: { id: `s-${n}`, name, address: 'Incheon, Yeonsu-gu' },
  time: n === 2 ? '11:30' : null,
  driverId: null,
  delivered: n === 1,
  products: 3,
  units: 12 + n,
  latitude,
  longitude,
  legMetres: 4000,
  addedLater: false,
  ...more,
});
const STOPS = [
  stop(1, 'Mezana Market', 37.41, 126.69),
  stop(2, 'Corner Halal Mart', 37.44, 126.72),
  stop(3, 'Silk Road Foods', 37.47, 126.7),
  stop(4, 'Ansan Green Store', 37.45, 126.65),
];

async function open(page: Page, theme: Theme, role: 'admin' | 'employee' = 'admin') {
  const sent: unknown[] = [];
  let order: string[] | null = null;
  await mockStore(page, { theme, orgType: 'distributor', role });
  await page.route('**/api/v1/orders/route**', (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as { order: string; orderIds: string[] };
      sent.push(body);
      order = body.order === 'mine' ? body.orderIds : null;
    }
    const by = order;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        date: seoulDay(0),
        days: [
          { date: seoulDay(0), stops: 4 },
          { date: seoulDay(1), stops: 2 },
        ],
        drivers: [{ id: 'd-1', name: 'Dilshod', stops: 2 }],
        start: { name: 'Haydar Wholesale', latitude: 37.42, longitude: 126.66 },
        arranged: !!by,
        metres: 21400,
        stops: by
          ? [...STOPS].sort((a, b) => by.indexOf(a.orderId) - by.indexOf(b.orderId))
          : STOPS,
        unplaced: [
          {
            orderId: 'o-9',
            date: seoulDay(0),
            store: { id: 's-9', name: 'New Mart', address: null },
            time: null,
            driverId: null,
            delivered: false,
            products: 1,
            units: 6,
          },
        ],
      }),
    });
  });
  return sent;
}

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

for (const [theme, width, height] of LOOKS) {
  test(`the day's route (${theme} ${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const sent = await open(page, theme);
    await page.goto('/app/route');
    const stops = page.getByTestId('route-stops').locator('li');
    await expect(stops).toHaveCount(4);
    await expect(stops.first()).toContainText('Mezana Market');
    await expect(stops.first()).toContainText('Delivered');
    await expect(page.getByTestId('route-unplaced')).toContainText('New Mart');
    // Only what is left goes to KakaoMap, from the seller's own place.
    await expect(page.getByTestId('route-kakao')).toHaveAttribute(
      'href',
      /link\/by\/car\/Haydar%20Wholesale,37\.420000,126\.660000\/Corner%20Halal%20Mart,/,
    );
    // Where the map can draw, give its tiles time before the picture.
    await page
      .locator('.maplibregl-canvas')
      .waitFor({ timeout: 4000 })
      .catch(() => undefined);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: resolve(SHOTS, `route-${theme}-${width}.png`) });

    await page.getByTestId('route-arrange').click();
    await page.getByRole('button', { name: 'Move Ansan Green Store up' }).click();
    await stops.nth(2).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: resolve(SHOTS, `arrange-${theme}-${width}.png`) });
    expect(
      await page.locator(SCROLLER).evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    expect(sent).toEqual([]);
    await page.getByTestId('route-save').click();
    await expect(page.getByTestId('route-arranged')).toBeVisible();
    await expect(stops.nth(2)).toContainText('Ansan Green Store');
    expect(sent).toEqual([
      { date: seoulDay(0), order: 'mine', orderIds: ['o-1', 'o-2', 'o-4', 'o-3'] },
    ]);
    await page.getByTestId('route-shortest').click();
    await expect(page.getByTestId('route-arranged')).toHaveCount(0);
  });
}

test('a driver sees the route and cannot arrange stops of others', async ({ page }) => {
  await open(page, 'modern', 'employee');
  await page.goto('/app/route');
  await expect(page.getByTestId('route-stops').locator('li')).toHaveCount(4);
  await expect(page.getByTestId('route-arrange')).toHaveCount(0);
});
