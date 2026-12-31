/**
 * Decided 2026-12-29 (owner, issue 166): a Manual supplier has its own categories, apart from the
 * store's product categories, and each item on its list can be in one.
 */
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let worker: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
let supplierId: string;
let secondId: string;
const items: string[] = [];
const store = () => api.as(admin, storeId);
const url = (rest = '') => `/market/custom-suppliers/${supplierId}${rest}`;

type Category = { id: string; name: string; sortOrder: number; version: number };
const detail = async (id = supplierId) =>
  (await store().get(`/market/custom-suppliers/${id}`).expect(200)).body as {
    categories: Category[];
    items: { id: string; categoryId: string | null; version: number }[];
  };
const auditOf = (id: string) => auditFor(id, { organizationId: storeId, userId: admin.userId });
const names = async () => (await detail()).categories.map((c) => c.name);
const add = async (name: string, id = supplierId) =>
  (await store().post(`/market/custom-suppliers/${id}/categories`).send({ name }).expect(201))
    .body as Category;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Store Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  worker = await api.hireEmployee(storeId, admin, 'Cashier');
  const supplier = async (name: string) =>
    (await store().post('/market/custom-suppliers').send({ name }).expect(201)).body.id as string;
  supplierId = await supplier('Global Service');
  secondId = await supplier('KB Halal');
  for (const name of ['Cola 1.5 L', 'Pear drink 450 ml', 'Rye flour']) {
    const productId = (await store().post('/market/products').send({ name }).expect(201)).body.id;
    items.push((await store().post(url('/items')).send({ productId }).expect(201)).body.id);
  }
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('a Manual supplier’s own categories (issue 166)', () => {
  it('starts with none; an admin adds them, last in the list, audited', async () => {
    expect((await detail()).categories).toEqual([]);
    const drinks = await add('Drinks');
    expect(drinks).toMatchObject({ name: 'Drinks', sortOrder: 0, archived: false, version: 1 });
    expect(await add('  Grocery ')).toMatchObject({ name: 'Grocery', sortOrder: 1 });
    expect(await names()).toEqual(['Drinks', 'Grocery']);
    expect((await auditOf(drinks.id))[0]).toMatchObject({
      action: 'custom_supplier_category.create',
      after: { name: 'Drinks' },
    });
    // The store's own product categories are not touched.
    const own = (await store().get('/market/product-categories').expect(200)).body;
    expect(own.items).toEqual([]);
  });

  it('refuses an empty, too long or taken name', async () => {
    await store().post(url('/categories')).send({ name: ' ' }).expect(400);
    await store()
      .post(url('/categories'))
      .send({ name: 'x'.repeat(61) })
      .expect(400);
    const taken = await store().post(url('/categories')).send({ name: 'drinks' }).expect(409);
    expect(taken.body.error.code).toBe('NAME_TAKEN');
    // Another supplier may use the same name.
    await add('Drinks', secondId);
  });

  it('renames and moves one, with the version it was read at', async () => {
    const grocery = (await detail()).categories[1]!;
    await store()
      .patch(url(`/categories/${grocery.id}`))
      .send({ name: 'Bakaliya' })
      .expect(428);
    const renamed = await store()
      .patch(url(`/categories/${grocery.id}`))
      .set('If-Match', '1')
      .send({ name: 'Bakaliya' })
      .expect(200);
    expect(renamed.body).toMatchObject({ name: 'Bakaliya', version: 2 });
    await store()
      .patch(url(`/categories/${grocery.id}`))
      .set('If-Match', '1')
      .send({ sortOrder: 0 })
      .expect(409);
    await add('Frozen');
    await store()
      .patch(url(`/categories/${grocery.id}`))
      .set('If-Match', '2')
      .send({ sortOrder: 0 })
      .expect(200);
    expect(await names()).toEqual(['Bakaliya', 'Drinks', 'Frozen']);
    expect((await detail()).categories.map((c) => c.sortOrder)).toEqual([0, 1, 2]);
    // A place past the end is the end.
    await store()
      .patch(url(`/categories/${grocery.id}`))
      .set('If-Match', '3')
      .send({ sortOrder: 99 })
      .expect(200);
    expect(await names()).toEqual(['Drinks', 'Frozen', 'Bakaliya']);
    await store()
      .patch(url(`/categories/${grocery.id}`))
      .set('If-Match', '4')
      .send({ name: 'DRINKS' })
      .expect(409);
  });

  it('puts one item in a category, when added or changed; null is Other', async () => {
    const [drinks] = (await detail()).categories;
    const before = (await detail()).items.find((i) => i.id === items[0])!;
    expect(before.categoryId).toBeNull();
    const change = (body: object, version: number) =>
      store()
        .patch(url(`/items/${items[0]}`))
        .set('If-Match', String(version))
        .send(body);
    const r = await change({ categoryId: drinks!.id }, before.version).expect(200);
    expect(r.body.categoryId).toBe(drinks!.id);
    expect(
      (await auditOf(items[0]!)).find((a) => a.action === 'custom_supplier_item.update'),
    ).toMatchObject({ before: { category: null }, after: { category: 'Drinks' } });
    // Another change keeps it.
    const priced = await change({ price: 9000 }, before.version + 1).expect(200);
    expect(priced.body.categoryId).toBe(drinks!.id);
    const other = await change({ categoryId: null }, before.version + 2).expect(200);
    expect(other.body.categoryId).toBeNull();

    const productId = (
      await store().post('/market/products').send({ name: 'Ayran 250 ml' }).expect(201)
    ).body.id;
    const added = await store()
      .post(url('/items'))
      .send({ productId, categoryId: drinks!.id })
      .expect(201);
    expect(added.body.categoryId).toBe(drinks!.id);
  });

  it('never takes a category of another supplier', async () => {
    const theirs = (await detail(secondId)).categories[0]!;
    const item = (await detail()).items[0]!;
    await store()
      .patch(url(`/items/${item.id}`))
      .set('If-Match', String(item.version))
      .send({ categoryId: theirs.id })
      .expect(404);
    await store()
      .put(url('/item-categories'))
      .send({ categoryId: theirs.id, itemIds: [item.id] })
      .expect(404);
    await store()
      .patch(url(`/categories/${theirs.id}`))
      .set('If-Match', '1')
      .send({ name: 'Mine' })
      .expect(404);
  });

  it('puts many items in one category at once, or none of them, audited once', async () => {
    const [drinks] = (await detail()).categories;
    const two = items.slice(0, 2);
    const move = (body: object) => store().put(url('/item-categories')).send(body);
    await move({ categoryId: drinks!.id, itemIds: [] }).expect(400);
    await move({ categoryId: drinks!.id, itemIds: [...two, storeId] }).expect(404);
    expect((await detail()).items.filter((i) => two.includes(i.id) && i.categoryId)).toEqual([]);
    expect((await move({ categoryId: drinks!.id, itemIds: two }).expect(200)).body).toEqual({
      moved: 2,
    });
    // Sent again, nothing changes and nothing is logged.
    expect((await move({ categoryId: drinks!.id, itemIds: two }).expect(200)).body).toEqual({
      moved: 0,
    });
    const rows = (await auditOf(supplierId)).filter(
      (a) => a.action === 'custom_supplier_item.categorize',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ after: { category: 'Drinks' } });
    expect((rows[0]!.before as { items: unknown[] }).items).toHaveLength(2);
  });

  it('removing one sends its items to Other; adding the name again brings them back', async () => {
    const [drinks] = (await detail()).categories;
    const inDrinks = async () =>
      (await detail()).items.filter((i) => i.categoryId === drinks!.id).length;
    expect(await inDrinks()).toBe(3);
    await store()
      .patch(url(`/categories/${drinks!.id}`))
      .set('If-Match', String(drinks!.version))
      .send({ archived: true })
      .expect(200);
    expect(await names()).toEqual(['Frozen', 'Bakaliya']);
    expect(await inDrinks()).toBe(0);
    await store()
      .put(url('/item-categories'))
      .send({ categoryId: drinks!.id, itemIds: [items[2]] })
      .expect(404);
    expect((await add('drinks')).id).toBe(drinks!.id);
    expect(await names()).toEqual(['Frozen', 'Bakaliya', 'drinks']);
    expect(await inDrinks()).toBe(3);
  });

  it('is for the store’s admins only, and another store never reaches it', async () => {
    const [first] = (await detail()).categories;
    const calls = (as: ReturnType<typeof store>) => [
      as.post(url('/categories')).send({ name: 'Sweets' }),
      as
        .patch(url(`/categories/${first!.id}`))
        .set('If-Match', String(first!.version))
        .send({ name: 'Sweets' }),
      as.put(url('/item-categories')).send({ categoryId: null, itemIds: [items[0]] }),
    ];
    for (const c of calls(api.as(worker, storeId))) await c.expect(403);
    for (const c of calls(api.as(otherAdmin, otherId))) await c.expect(404);
    for (const c of calls(api.as(otherAdmin, storeId))) await c.expect(404);
    expect(await names()).toEqual(['Frozen', 'Bakaliya', 'drinks']);
  });

  it('a copy of a public supplier takes its working categories along', async () => {
    await store().patch(url()).set('If-Match', '1').send({ public: true }).expect(200);
    const other = api.as(otherAdmin, otherId);
    const copy = (await other.post(`/market/public-suppliers/${supplierId}/add`).expect(201)).body;
    const got = (await other.get(`/market/custom-suppliers/${copy.customSupplierId}`).expect(200))
      .body as Awaited<ReturnType<typeof detail>>;
    expect(got.categories.map((c) => c.name)).toEqual(['drinks']);
    expect(got.items.filter((i) => i.categoryId === got.categories[0]!.id)).toHaveLength(3);
    expect(got.items.filter((i) => i.categoryId === null)).toHaveLength(1);
  });

  it('the store’s assistant reads the list short, adds a category and sorts items into it', async () => {
    const key = (
      await store().post('/agent-keys').send({ name: 'Bot', access: 'write' }).expect(201)
    ).body.key as string;
    const tool = async (name: string, args: object) => {
      const r = await request(app.getHttpServer())
        .post('/api/v1/mcp')
        .set('Authorization', `Bearer ${key}`)
        .set('Accept', 'application/json, text/event-stream')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
        .expect(200);
      expect(r.body.result.isError, r.body.result.content[0].text).toBe(false);
      return JSON.parse(r.body.result.content[0].text);
    };
    const list = await tool('list_manual_suppliers', {});
    expect(list.items.map((s: { name: string }) => s.name)).toContain('Global Service');
    const sweets = await tool('add_manual_supplier_category', {
      supplier_id: supplierId,
      name: 'Baking',
    });
    const flour = (await tool('manual_supplier_items', { supplier_id: supplierId })).items.find(
      (i: { name: string }) => i.name === 'Rye flour',
    );
    // Its version is for linking it to a product (issue 209).
    expect(flour).toEqual({
      id: items[2],
      name: 'Rye flour',
      version: expect.any(Number),
      linked: true,
    });
    await tool('sort_manual_supplier_items', {
      supplier_id: supplierId,
      category_id: sweets.id,
      item_ids: [flour.id],
    });
    const after = await tool('manual_supplier_items', { supplier_id: supplierId });
    expect(after.items.find((i: { id: string }) => i.id === flour.id).category).toBe('Baking');
  });
});
