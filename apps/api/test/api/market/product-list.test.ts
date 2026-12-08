/**
 * Decided 2026-12-08 (owner): the product list pages through every product with a total, takes
 * filters, and products sit in one category each (categories are product types).
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let other: Session;
let storeId: string;
let otherId: string;
const store = () => api.as(admin, storeId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Shelf Admin');
  other = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Shelf Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('product list: every page, total, categories and filters', () => {
  let drinks: string;
  let sweets: string;

  it('pages past the first 100 and counts them all', async () => {
    for (let i = 0; i < 105; i += 1) {
      await store()
        .post('/market/products')
        .send({ name: `P${String(i).padStart(3, '0')}`, halalStatus: i % 2 ? 'halal' : 'unknown' })
        .expect(201);
    }
    const first = await store().get('/market/products?limit=100').expect(200);
    expect(first.body.items).toHaveLength(100);
    expect(first.body.total).toBe(105);
    expect(first.body.nextCursor).toBeTruthy();
    const next = await store()
      .get(`/market/products?limit=100&cursor=${first.body.nextCursor}`)
      .expect(200);
    expect(next.body.items.map((p: { name: string }) => p.name)).toEqual([
      'P100',
      'P101',
      'P102',
      'P103',
      'P104',
    ]);
    expect(next.body.nextCursor).toBeNull();
  });

  it('puts a product in one category and lists categories with counts', async () => {
    drinks = (await store().post('/market/product-categories').send({ name: 'Drinks' }).expect(201))
      .body.id;
    sweets = (await store().post('/market/product-categories').send({ name: 'Sweets' }).expect(201))
      .body.id;
    const cola = await store()
      .post('/market/products')
      .send({ name: 'Cola', halalStatus: 'halal', typeId: drinks })
      .expect(201);
    expect(cola.body.type).toEqual({ id: drinks, name: 'Drinks' });
    // Moving it to another category replaces the first: one category per product.
    const moved = await store()
      .patch(`/market/products/${cola.body.id}`)
      .set('If-Match', `"${cola.body.version}"`)
      .send({ typeId: sweets })
      .expect(200);
    expect(moved.body.type).toEqual({ id: sweets, name: 'Sweets' });
    const audit = await auditFor(cola.body.id, { organizationId: storeId, userId: admin.userId });
    expect(audit.length).toBeGreaterThanOrEqual(2);

    // Renaming keeps its products; another organization cannot touch it.
    const renamed = await store()
      .patch(`/market/product-categories/${sweets}`)
      .send({ name: 'Sweets and drinks' })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: 'Sweets and drinks', productCount: 1 });
    await store()
      .patch(`/market/product-categories/${sweets}`)
      .send({ name: 'drinks' })
      .expect(409);
    await api
      .as(other, otherId)
      .patch(`/market/product-categories/${sweets}`)
      .send({ name: 'Mine' })
      .expect(404);
    const catAudit = await auditFor(sweets, { organizationId: storeId, userId: admin.userId });
    expect(catAudit.map((a) => a.action)).toEqual(['product_type.create', 'product_type.rename']);

    const cats = await store().get('/market/product-categories').expect(200);
    expect(cats.body).toMatchObject({
      items: [
        { id: drinks, name: 'Drinks', productCount: 0 },
        { id: sweets, name: 'Sweets and drinks', productCount: 1 },
      ],
      uncategorized: 105,
      total: 106,
    });
    // Another organization sees none of them.
    const theirs = await api.as(other, otherId).get('/market/product-categories').expect(200);
    expect(theirs.body).toEqual({ items: [], uncategorized: 0, total: 0, noBarcode: 0 });
  });

  it('filters by category, halal status and availability', async () => {
    const inSweets = await store().get(`/market/products?category=${sweets}`).expect(200);
    expect(inSweets.body).toMatchObject({ total: 1, items: [{ name: 'Cola' }] });
    const none = await store().get('/market/products?category=none&limit=1').expect(200);
    expect(none.body.total).toBe(105);
    const halal = await store().get('/market/products?halal=unknown&limit=1').expect(200);
    expect(halal.body.total).toBe(53);
    const off = await store().get('/market/products?available=false').expect(200);
    expect(off.body.total).toBe(0);
    const combined = await store().get('/market/products?halal=halal&q=P10').expect(200);
    expect(combined.body.items.map((p: { name: string }) => p.name)).toEqual(['P101', 'P103']);
    await store().get('/market/products?category=nonsense').expect(400);
  });
});
