import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalogTokenOrg } from '../../src/market/catalog-links.service';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md CAT-1 to CAT-10): a
 * distributor shares its catalog as a public link. Anyone sees the visible products without an
 * account; a store admin signs in to order. A store not yet accepted sends a request and its
 * basket waits as a saved order.
 */
let app: INestApplication;
let api: Api;
let dist: { id: string; admin: Session };
let other: { id: string; admin: Session };
let store: { id: string; admin: Session };
let fresh: { id: string; admin: Session };
let staff: Session;
let rice: string;
let oil: string;
let secret: string;
let token = '';

async function org(name: string, type: 'distributor' | 'contractor') {
  const admin = await api.register(`${name} Admin`);
  const id = await api.createOrganization(admin, name, type);
  return { id, admin };
}

const pub = (t: string, q = '') => api.http.get(`/api/v1/public/catalog/${t}${q}`);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  store = await org('Mezana Market', 'contractor');
  fresh = await org('Corner Mart', 'contractor');
  staff = await api.hireEmployee(store.id, store.admin, 'Store Clerk');
  const d = () => api.as(dist.admin, dist.id);
  const grains = (await d().post('/market/product-categories').send({ name: 'Grains' })).body;
  rice = (
    await d()
      .post('/market/products')
      .send({ name: 'Basmati rice 5kg', anchorPrice: 12000, caseQuantity: 4, typeId: grains.id })
      .expect(201)
  ).body.id;
  oil = (
    await d()
      .post('/market/products')
      .send({ name: 'Sunflower oil', anchorPrice: 5000 })
      .expect(201)
  ).body.id;
  secret = (
    await d()
      .post('/market/products')
      .send({ name: 'Secret item', anchorPrice: 1, hidden: true })
      .expect(201)
  ).body.id;
  await d().put(`/market/products/${oil}/sale`).send({ salePrice: 4500, until: null }).expect(200);
  // The store already buys from the distributor.
  const join = await d().post('/market/join-link').expect(201);
  const u = new URL(join.body.link.path, 'http://x');
  const r = await api
    .as(store.admin, store.id)
    .post(`/market/join/${u.searchParams.get('to')}/${u.searchParams.get('key')}`)
    .expect(201);
  await d().post(`/applications/${r.body.id}/approve`).expect(200);
  await d().post('/market/join-link').expect(201);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('public catalog link (CAT-1 to CAT-10)', () => {
  it('only the distributor’s admins make and see the link; audited', async () => {
    const d = () => api.as(dist.admin, dist.id);
    expect((await d().get('/market/catalog-link').expect(200)).body).toEqual({
      link: null,
      last30Days: { views: 0, requests: 0, orders: 0 },
    });
    const made = await d().post('/market/catalog-link').expect(201);
    token = made.body.link.token;
    expect(made.body.link).toMatchObject({ path: `/c/${token}`, showPrices: true });
    // The token names the organization; the browser sends nothing else.
    expect(catalogTokenOrg(token)).toBe(dist.id);
    await api.as(store.admin, store.id).post('/market/catalog-link').expect(403);
    await api.as(store.admin, store.id).get('/market/catalog-link').expect(403);
    expect(
      (await api.as(other.admin, other.id).get('/market/catalog-link').expect(200)).body.link,
    ).toBeNull();
    const audit = await auditFor(made.body.link.id, {
      organizationId: dist.id,
      userId: dist.admin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('catalog_link.create');
  });

  it('anyone sees visible products with prices, per item and per box, and no secrets', async () => {
    const res = await pub(token).expect(200);
    expect(res.body.supplier).toMatchObject({ id: dist.id, name: 'Halal Wholesale' });
    expect(res.body.showPrices).toBe(true);
    expect(res.body.index).toBe(false);
    expect(res.body.categories).toEqual([expect.objectContaining({ name: 'Grains' })]);
    const ids = res.body.items.map((i: { id: string }) => i.id);
    expect(ids).toEqual(expect.arrayContaining([rice, oil]));
    expect(ids).not.toContain(secret);
    const r = res.body.items.find((i: { id: string }) => i.id === rice);
    expect(r).toMatchObject({ price: 12000, boxPrice: 48000, caseQuantity: 4, sale: null });
    const o = res.body.items.find((i: { id: string }) => i.id === oil);
    expect(o.sale).toMatchObject({ salePrice: 4500 });
    // No stock, costs, other stores or tiers.
    const keys = Object.keys(r);
    for (const k of ['onHand', 'stock', 'cost', 'tier', 'yourPrice', 'barcodes'])
      expect(keys).not.toContain(k);
    // Search and category filter.
    const found = await pub(token, '?q=rice').expect(200);
    expect(found.body.items.map((i: { id: string }) => i.id)).toEqual([rice]);
    const grain = res.body.categories[0].id;
    expect((await pub(token, `?type=${grain}`).expect(200)).body.items).toHaveLength(1);
    await pub(token, '?type=nope').expect(400);
    await pub(token, '?preview=yes').expect(400);
  });

  it('a wrong, made-up or other organization’s token answers 404', async () => {
    await pub(`${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`).expect(404);
    await pub('short').expect(404);
    const otherLink = await api.as(other.admin, other.id).post('/market/catalog-link').expect(201);
    // Another distributor's id with this token's random part does not open anything.
    const forged = otherLink.body.link.token.slice(0, 22) + token.slice(22);
    await pub(forged).expect(404);
  });

  it('the distributor hides prices; the page then shows none', async () => {
    const d = () => api.as(dist.admin, dist.id);
    await d().patch('/market/catalog-link').send({ showPrices: 'no' }).expect(400);
    await d().patch('/market/catalog-link').send({ showPrices: false }).expect(200);
    const res = await pub(token).expect(200);
    expect(res.body.showPrices).toBe(false);
    for (const i of res.body.items)
      expect(i).toMatchObject({ price: null, boxPrice: null, sale: null });
    await d().patch('/market/catalog-link').send({ showPrices: true }).expect(200);
  });

  it('an accepted store’s basket becomes its saved order for New order', async () => {
    const as = () => api.as(store.admin, store.id);
    const res = await as()
      .post(`/market/catalog/${token}/order`)
      .send({
        lines: [
          { productId: rice, quantity: 8 },
          { productId: rice, quantity: 4 },
        ],
      })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'approved', requested: false, lines: 1 });
    const drafts = (await as().get('/market/order-drafts').expect(200)).body.items;
    expect(drafts).toEqual([
      expect.objectContaining({
        supplier: expect.objectContaining({ id: dist.id }),
        lines: [expect.objectContaining({ productId: rice, quantity: 12 })],
      }),
    ]);
    // Placing it counts an order for the link.
    await as()
      .post(`/market/order-drafts/${res.body.draftId}/discard`)
      .send({ reason: 'placed' })
      .expect(200);
  });

  it('a store not yet accepted sends a request, and its basket waits', async () => {
    const as = () => api.as(fresh.admin, fresh.id);
    const res = await as()
      .post(`/market/catalog/${token}/order`)
      .send({ lines: [{ productId: oil, quantity: 3 }] })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'pending', requested: true });
    // The saved order shows once the distributor accepts.
    expect((await as().get('/market/order-drafts').expect(200)).body.items).toEqual([]);
    const apps = await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.contractorLink.findMany({ where: { contractorOrgId: fresh.id } }),
    );
    expect(apps).toEqual([expect.objectContaining({ status: 'pending', source: 'catalog_link' })]);
    // Asking again does not send a second request.
    const again = await as()
      .post(`/market/catalog/${token}/order`)
      .send({ lines: [{ productId: oil, quantity: 5 }] })
      .expect(200);
    expect(again.body).toMatchObject({ status: 'pending', requested: false });
    await api.as(dist.admin, dist.id).post(`/applications/${apps[0]!.id}/approve`).expect(200);
    const drafts = (await as().get('/market/order-drafts').expect(200)).body.items;
    expect(drafts[0].lines).toEqual([expect.objectContaining({ productId: oil, quantity: 5 })]);
  });

  it('only a store admin orders; hidden products and bad bodies are refused', async () => {
    await api
      .as(staff, store.id)
      .post(`/market/catalog/${token}/order`)
      .send({ lines: [{ productId: rice, quantity: 1 }] })
      .expect(403);
    await api
      .as(dist.admin, dist.id)
      .post(`/market/catalog/${token}/order`)
      .send({ lines: [{ productId: rice, quantity: 1 }] })
      .expect(403);
    const as = () => api.as(store.admin, store.id);
    await as()
      .post(`/market/catalog/${token}/order`)
      .send({ lines: [{ productId: secret, quantity: 1 }] })
      .expect(400);
    await as().post(`/market/catalog/${token}/order`).send({ lines: [] }).expect(400);
    await as()
      .post(`/market/catalog/${token}/order`)
      .send({ lines: [{ productId: rice, quantity: 0 }] })
      .expect(400);
    await as()
      .post(`/market/catalog/${token}/order`)
      .send({ lines: [{ productId: rice, quantity: 1 }], price: 1 })
      .expect(400);
    await as()
      .post('/market/catalog/short/order')
      .send({ lines: [{ productId: rice, quantity: 1 }] })
      .expect(404);
  });

  it('counts views, requests and orders for the distributor only', async () => {
    const stats = (await api.as(dist.admin, dist.id).get('/market/catalog-link').expect(200)).body
      .last30Days;
    expect(stats.views).toBeGreaterThanOrEqual(2);
    const before = stats.views;
    await pub(token, '?preview=1').expect(200);
    expect(
      (await api.as(dist.admin, dist.id).get('/market/catalog-link').expect(200)).body.last30Days
        .views,
    ).toBe(before);
    expect(stats).toMatchObject({ requests: 1, orders: 1 });
    expect(
      (await api.as(other.admin, other.id).get('/market/catalog-link').expect(200)).body.last30Days,
    ).toEqual({ views: 0, requests: 0, orders: 0 });
  });

  it('the link card is a short public summary and names no other organization', async () => {
    const before = (await api.as(dist.admin, dist.id).get('/market/catalog-link').expect(200)).body
      .last30Days.views;
    const res = await api.http.get(`/api/v1/public/catalog/${token}/card`).expect(200);
    expect(res.body).toMatchObject({
      name: 'Halal Wholesale',
      productCount: 2,
      categories: ['Grains'],
      logoUrl: null,
      photos: [],
      index: false,
    });
    expect(res.body.version).toMatch(/^\d+$/);
    expect(res.body).not.toHaveProperty('token');
    expect(res.body).not.toHaveProperty('items');
    expect(res.body).not.toHaveProperty('price');
    expect(JSON.stringify(res.body)).not.toContain('12000');
    // The card is not a view.
    expect(
      (await api.as(dist.admin, dist.id).get('/market/catalog-link').expect(200)).body.last30Days
        .views,
    ).toBe(before);
    await api.http.get('/api/v1/public/catalog/short/card').expect(404);
    const otherLink = (await api.as(other.admin, other.id).get('/market/catalog-link').expect(200))
      .body.link;
    const otherCard = await api.http
      .get(`/api/v1/public/catalog/${otherLink.token}/card`)
      .expect(200);
    expect(otherCard.body.name).toBe('Other Wholesale');
    expect(otherCard.body.productCount).toBe(0);
  });

  it('a new link stops the old one; off turns it off and says so', async () => {
    const d = () => api.as(dist.admin, dist.id);
    const kept = await d().post('/market/catalog-link/on').expect(200);
    expect(kept.body.link.token).toBe(token);
    const next = await d().post('/market/catalog-link').expect(201);
    await pub(token).expect(404);
    await pub(next.body.link.token).expect(200);
    expect((await d().post('/market/catalog-link/off').expect(200)).body).toEqual({ link: null });
    await pub(next.body.link.token).expect(404);
    await api.http.get(`/api/v1/public/catalog/${next.body.link.token}/card`).expect(404);
    await d().post('/market/catalog-link/off').expect(404);
    await d().patch('/market/catalog-link').send({ showPrices: true }).expect(404);
    const audit = await auditFor(next.body.link.id, {
      organizationId: dist.id,
      userId: dist.admin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('catalog_link.revoke');
  });
});

describe('public catalog pages and photo copies (decided 2026-12-14)', () => {
  it('returns a page and still finds a later product by search or category', async () => {
    const seller = await org('Paged Wholesale', 'distributor');
    const d = () => api.as(seller.admin, seller.id);
    const grains = (await d().post('/market/product-categories').send({ name: 'Grains' })).body;
    const oils = (await d().post('/market/product-categories').send({ name: 'Oils' })).body;
    const ids: string[] = [];
    for (let n = 1; n <= 25; n += 1) {
      const row = await d()
        .post('/market/products')
        .send({
          name: `Paged item ${String(n).padStart(2, '0')}`,
          anchorPrice: 1000 + n,
          typeId: n === 25 ? oils.id : grains.id,
        })
        .expect(201);
      ids.push(row.body.id as string);
    }
    const made = await d().post('/market/catalog-link').expect(201);
    const link = made.body.link.token as string;
    const before = (await d().get('/market/catalog-link').expect(200)).body.last30Days.views;
    const all = await pub(link).expect(200);
    expect(all.body.total).toBe(25);
    expect(all.body.items).toHaveLength(25);
    expect(all.body.limit).toBeNull();
    expect(all.body.categories.map((c: { name: string }) => c.name).sort()).toEqual([
      'Grains',
      'Oils',
    ]);
    const page = await pub(link, '?limit=10').expect(200);
    expect(page.body.items).toHaveLength(10);
    expect(page.body.total).toBe(25);
    expect(page.body.limit).toBe(10);
    expect(page.body.offset).toBe(0);
    expect(page.body.categories).toHaveLength(2);
    const next = await pub(link, '?limit=10&offset=10').expect(200);
    const pageIds = new Set(
      [...page.body.items, ...next.body.items].map((i: { id: string }) => i.id),
    );
    expect(pageIds.size).toBe(20);
    const needle = ids[24]!;
    expect(page.body.items.map((i: { id: string }) => i.id)).not.toContain(needle);
    const found = await pub(link, '?q=item%2025&limit=10').expect(200);
    expect(found.body.items.map((i: { id: string }) => i.id)).toEqual([needle]);
    expect(found.body.total).toBe(1);
    const oilsOnly = await pub(link, `?type=${oils.id}&limit=10`).expect(200);
    expect(oilsOnly.body.items.map((i: { id: string }) => i.id)).toEqual([needle]);
    expect(oilsOnly.body.categories).toHaveLength(2);
    // The first page counts one view; a later page and a search do not.
    const views = (await d().get('/market/catalog-link').expect(200)).body.last30Days.views;
    expect(views).toBe(before + 2);
    await pub(link, '?limit=10&offset=20').expect(200);
    await pub(link, '?q=item').expect(200);
    expect((await d().get('/market/catalog-link').expect(200)).body.last30Days.views).toBe(views);
    await pub(link, '?limit=0').expect(400);
    await pub(link, '?limit=101').expect(400);
  });

  it('stores a small copy beside the original and the catalog points at both', async () => {
    const sharp = (await import('sharp')).default;
    const jpeg = await sharp({
      create: { width: 900, height: 700, channels: 3, background: '#8b4513' },
    })
      .jpeg({ quality: 90 })
      .toBuffer();
    const seller = await org('Photo Wholesale', 'distributor');
    const d = () => api.as(seller.admin, seller.id);
    const image = await d()
      .post('/market/product-images')
      .attach('file', jpeg, 'can.jpg')
      .expect(201);
    expect(image.body.imageKey).toMatch(/\.product\..+\.jpg$/);
    expect(image.body.thumbnailUrl).toMatch(/\.thumb\..+\.webp\?/);
    const product = await d()
      .post('/market/products')
      .send({ name: 'Photo can', anchorPrice: 900, imageKey: image.body.imageKey })
      .expect(201);
    const link = (await d().post('/market/catalog-link').expect(201)).body.link.token as string;
    const page = await pub(link).expect(200);
    const item = page.body.items.find((i: { id: string }) => i.id === product.body.id);
    expect(item.imageUrl).toContain(image.body.imageKey);
    expect(item.thumbnailUrl).toMatch(/\.thumb\..+\.webp\?/);
    expect(item.thumbnailUrl).not.toBe(item.imageUrl);
    const original = await api.http.get(
      new URL(item.imageUrl).pathname + new URL(item.imageUrl).search,
    );
    expect(original.status).toBe(200);
    expect(Buffer.from(original.body).equals(jpeg)).toBe(true);
    const thumb = await api.http.get(
      new URL(item.thumbnailUrl).pathname + new URL(item.thumbnailUrl).search,
    );
    expect(thumb.status).toBe(200);
    expect(thumb.headers['content-type']).toContain('image/webp');
    expect(Number(thumb.headers['content-length'])).toBeLessThan(jpeg.length);
    expect(thumb.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });
});
