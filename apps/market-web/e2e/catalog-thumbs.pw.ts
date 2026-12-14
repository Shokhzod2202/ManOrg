import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * Decided 2026-12-14: a large public catalog on a phone must not request original photos until
 * one picture is opened. iPhone 13 is the Playwright device for this project. The user agent is
 * Telegram's in-app browser on iOS, which is where a full catalog of originals froze.
 */
const TOKEN = 'e2e-catalog-token';
const N = 420;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.use({
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Telegram-iOS/10.0',
});

function catalogBody(url: URL) {
  const q = (url.searchParams.get('q') ?? '').toLowerCase();
  const type = url.searchParams.get('type') ?? '';
  const offset = Number(url.searchParams.get('offset') ?? 0);
  const limit = Number(url.searchParams.get('limit') ?? 48);
  const all = Array.from({ length: N }, (_, i) => {
    const n = i + 1;
    const oils = n > 400;
    return {
      id: `p${n}`,
      name: oils ? `Needle ${n}` : `Grain ${n}`,
      productCode: String(10000 + n),
      packQuantity: 500,
      packUnit: 'g',
      caseQuantity: null,
      sellUnit: 'item',
      halalStatus: null,
      available: true,
      type: oils ? { id: 'oils', name: 'Oils' } : { id: 'grains', name: 'Grains' },
      imageUrl: `http://img.e2e/full/${n}.jpg`,
      thumbnailUrl: `http://img.e2e/thumb/${n}.webp`,
      moreImageUrls: [],
      moreThumbnailUrls: [],
      price: 1000 + n,
      boxPrice: null,
      sale: null,
    };
  });
  const matched = all.filter((item) => {
    if (type && item.type.id !== type) return false;
    if (q && !item.name.toLowerCase().includes(q) && !item.productCode.includes(q)) return false;
    return true;
  });
  return {
    supplier: {
      id: 'dist-e2e',
      name: 'Asorty Group',
      typeLabel: 'Distributor',
      description: 'Wholesale',
      address: null,
      phone: null,
      logoUrl: null,
    },
    showPrices: true,
    index: false,
    categories: [
      { id: 'grains', name: 'Grains' },
      { id: 'oils', name: 'Oils' },
    ],
    promotions: [],
    items: matched.slice(offset, offset + limit),
    total: matched.length,
    limit,
    offset,
    featured: [],
  };
}

async function install(page: Page) {
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/session/**', (route) => json(route, {}, 401));
  await page.route('**/api/v1/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/api\/v1/, '');
    if (path === `/public/catalog/${TOKEN}`) return json(route, catalogBody(url));
    if (route.request().method() !== 'GET') return json(route, {});
    return json(route, { items: [], total: 0 });
  });
  await page.route('http://img.e2e/**', async (route) => {
    // The original is slow on purpose, so the loading state is on screen before it arrives.
    if (route.request().url().includes('/full/')) await new Promise((r) => setTimeout(r, 400));
    await route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
}

test('a phone catalog loads small copies, then one original', async ({ page }) => {
  const thumbs: string[] = [];
  const full: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (url.includes('/thumb/')) thumbs.push(url);
    if (url.includes('/full/')) full.push(url);
  });
  await install(page);
  await page.goto(`/c/${TOKEN}`);
  await expect(page.getByTestId('public-catalog')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Asorty Group' })).toBeVisible();
  await expect(page.getByTestId('catalog-items').locator('article')).toHaveCount(48);
  await expect(page.getByTestId('product-photo').first()).toBeVisible();
  await expect.poll(() => thumbs.length).toBeGreaterThan(0);
  expect(full).toEqual([]);
  expect(thumbs.length).toBeLessThanOrEqual(48);

  await page.getByRole('button', { name: 'Oils' }).click();
  await expect(page.getByTestId('catalog-items').locator('article')).toHaveCount(20);
  await expect(page.getByText('Needle 420')).toBeVisible();

  await page.getByRole('button', { name: 'All' }).click();
  await page.getByTestId('catalog-search').fill('Needle 420');
  await expect(page.getByTestId('catalog-items').locator('article')).toHaveCount(1);
  await expect(page.getByText('Needle 420')).toBeVisible();
  await page.getByTestId('catalog-search').fill('');
  await expect(page.getByTestId('catalog-items').locator('article')).toHaveCount(48);
  await expect(page.getByTestId('catalog-more')).toBeVisible();
  const beforeMore = await page.getByTestId('catalog-items').locator('article').count();
  await page.getByTestId('catalog-more').click();
  await expect(page.getByTestId('catalog-items').locator('article')).toHaveCount(beforeMore + 48);

  expect(full).toEqual([]);
  await page.getByTestId('picture-open').first().click();
  await expect(page.getByTestId('picture-loading')).toBeVisible();
  await expect(page.getByTestId('picture-full')).toBeVisible();
  expect(full).toHaveLength(1);
  expect(full[0]).toContain('/full/');
});
