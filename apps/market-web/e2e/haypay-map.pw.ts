import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { mockStore, THEMES } from './mock-api';

/**
 * Decided 2026-12-20 (owner): the distributor's Map tab is HayPay's map, the same in every way:
 * the places on the map, Near me (Stores, Restaurants, Mosques within 5 km), search by name and a
 * place's card with directions. The checks use the panel, which works even where the map itself
 * cannot draw (no WebGL); the screenshots show the map too when it can.
 */
const SHOTS = process.env.SHOTS_DIR ?? 'test-results/shots';
const DOCS = join(__dirname, '../../../docs/distributor-map');
/** A spot in Incheon with halal shops, restaurants and mosques within 5 km. */
const HERE = { latitude: 37.4552, longitude: 126.6538 };

for (const theme of THEMES) {
  test(`Distributor Map tab is HayPay's map (${theme})`, async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation(HERE);
    await mockStore(page, { theme, orgType: 'distributor' });
    await page.goto('/app/map');

    await expect(page.getByTestId('map-page')).toBeVisible();
    await expect(page.getByTestId('stores-map')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
    // The 66px bottom tab bar still shows, with Map on.
    await expect(page.getByRole('link', { name: 'Map' }).first()).toBeVisible();

    // As on a phone: the map opens on the person (the blue dot) before they tap Near me. Where the
    // map cannot draw, the dot never shows and the panel is checked all the same.
    await page
      .locator('.maplibregl-user-location-dot')
      .waitFor({ timeout: 15_000 })
      .catch(() => undefined);
    await page.waitForTimeout(1500);

    // Near me → Stores: every store within 5 km, closest first.
    await page.getByTestId('near-me-toggle').click();
    await page.getByTestId('near-stores').click();
    await expect(page.getByTestId('near-count')).toContainText('within 5 km');
    const rows = page.getByTestId('near-list').getByTestId('near-row');
    expect(await rows.count()).toBeGreaterThan(0);
    // The map's tiles and pins come from the network; give them time before the picture.
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${SHOTS}/map-${theme}-near-stores.png`, scale: 'css' });
    if (theme === 'modern') {
      mkdirSync(DOCS, { recursive: true });
      await page.screenshot({ path: join(DOCS, 'near-stores.png'), scale: 'css' });
    }

    // Mosques and restaurants too.
    await page.getByTestId('near-mosques').click();
    await expect(page.getByTestId('near-count')).toContainText('mosques within 5 km');
    await page.getByTestId('near-restaurants').click();
    await expect(page.getByTestId('near-count')).toContainText('restaurants within 5 km');

    // A row opens the place's card with directions; Back returns to the list.
    await rows.first().click();
    const card = page.getByTestId('place-card');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('directions-kakao')).toBeVisible();
    await expect(card.getByTestId('directions-naver')).toBeVisible();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOTS}/map-${theme}-card.png`, scale: 'css' });
    if (theme === 'modern') {
      mkdirSync(DOCS, { recursive: true });
      await page.screenshot({ path: join(DOCS, 'place-card.png'), scale: 'css' });
    }
    await page.getByTestId('near-back').click();
    await expect(page.getByTestId('near-list')).toBeVisible();

    // Search by name, at any distance.
    await page.getByTestId('map-search-open').click();
    await page.getByTestId('map-search-input').fill('a');
    await expect(page.getByTestId('map-search-list')).toBeVisible();
    await page.getByTestId('map-search-close').click();

    // The panel folds to the Near me row.
    await page.getByTestId('map-fold').click();
    await expect(page.getByTestId('map-panel')).toHaveAttribute('data-folded', 'true');
    if (theme === 'modern') {
      await page.waitForTimeout(800);
      await page.screenshot({ path: join(DOCS, 'folded.png'), scale: 'css' });
    }

    // Nothing sideways at phone width.
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(wide).toBe(false);
    expect(errors).toEqual([]);
  });
}
