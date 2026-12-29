/**
 * Decided 2026-12-29 (owner, issue 167): a store gives the real supplier access to its Manual
 * supplier's page. Nothing moves or is archived; the supplier looks after items and prices.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, ownerDb, resetDatabase } from '../../helpers/db';
import { buildWorld, type World } from '../../helpers/world';

let app: INestApplication;
let api: Api;
let w: World;
let manager: Session;
let seller: { id: string; admin: Session };
let other: { id: string; admin: Session };
let supplierId: string;
let itemId: string;
let accessId: string;
const store = () => api.as(w.contractor.admin, w.contractor.id);
const supplier = () => api.as(seller.admin, seller.id);
const path = (id = supplierId) => `/market/custom-suppliers/${id}/access`;
const shared = (rest = '') => `/market/shared-lists/${accessId}${rest}`;
const storeCtx = () => ({ organizationId: w.contractor.id, userId: w.contractor.admin.userId });
const pickupOn = addDays(localDate('Asia/Seoul'), 1);

const distributor = async (name: string, listed: boolean) => {
  const admin = await api.register(`${name} Admin`);
  const id = await api.createOrganization(admin, name, 'distributor');
  await asOwner({ organizationId: id, userId: admin.userId }, (tx) =>
    tx.organization.update({ where: { id }, data: { directoryListed: listed } }),
  );
  return { id, admin };
};
const told = async (who: Session, orgId: string, type: string) =>
  (
    await asOwner({ organizationId: orgId, userId: who.userId }, (tx) =>
      tx.notification.findMany({
        where: { userId: who.userId, type },
        orderBy: { createdAt: 'asc' },
      }),
    )
  ).map((n) => n.payload as Record<string, unknown>);
const newSupplier = async (name: string) =>
  (await store().post('/market/custom-suppliers').send({ name, note: 'Secret note' }).expect(201))
    .body.id as string;
const order = () =>
  store()
    .post(`/market/custom-suppliers/${supplierId}/orders`)
    .send({ pickupOn, lines: [{ itemId, quantity: 2 }] })
    .expect(201);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  const m = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  await asOwner({ organizationId: w.contractor.id, userId: w.contractor.admin.userId }, (tx) =>
    tx.membership.updateMany({ where: { userId: m.userId }, data: { manager: true } }),
  );
  manager = m;
  seller = await distributor('Global Service', true);
  other = await distributor('Hidden Trade', false);
  supplierId = await newSupplier('Global');
  const p = await store().post('/market/products').send({ name: 'Rice' }).expect(201);
  itemId = (
    await store()
      .post(`/market/custom-suppliers/${supplierId}/items`)
      .send({ productId: p.body.id, unit: 'box', unitsPerBox: 10, price: 10000 })
      .expect(201)
  ).body.id;
  await order();
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('offering access', () => {
  it('is for store admins, for their own supplier, and an account they can find', async () => {
    expect((await store().get(path()).expect(200)).body).toEqual({ access: null });
    const body = { organizationId: seller.id };
    await api.as(manager, w.contractor.id).post(path()).send(body).expect(403);
    await api.as(manager, w.contractor.id).get(path()).expect(200);
    await supplier().post(path()).send(body).expect(403);
    await api.as(w.contractor.admin, seller.id).post(path()).send(body).expect(404);
    await store().post(path()).send({}).expect(400);
    await store().post(path()).send({ organizationId: other.id }).expect(404);
    // A store is not a supplier.
    await store().post(path()).send({ organizationId: w.contractor.id }).expect(404);
    await store().post(path('00000000-0000-4000-8000-0000000000aa')).send(body).expect(404);
  });

  it('shows the supplier the offer; nothing can be changed before it accepts', async () => {
    const r = await store().post(path()).send({ organizationId: seller.id }).expect(201);
    accessId = r.body.access.id;
    expect(r.body.access).toMatchObject({
      status: 'offered',
      organization: { id: seller.id, name: 'Global Service' },
      acceptedAt: null,
    });
    const again = await store().post(path()).send({ organizationId: seller.id }).expect(409);
    expect(again.body.error.code).toBe('ACCESS_OPEN');
    expect(await told(seller.admin, seller.id, 'supplier.access_offered')).toMatchObject([
      { accessId, storeName: expect.any(String) },
    ]);
    const list = await supplier().get('/market/shared-lists').expect(200);
    expect(list.body.items).toMatchObject([
      { id: accessId, status: 'offered', supplierName: 'Global', itemCount: 1, openOrders: 1 },
    ]);
    const early = await supplier()
      .patch(shared(`/items/${itemId}`))
      .set('If-Match', '1')
      .send({ price: 1 })
      .expect(409);
    expect(early.body.error.code).toBe('NOT_ACTIVE');
    // An order placed before it accepts is not announced to it.
    await order();
    expect(await told(seller.admin, seller.id, 'order.shared')).toEqual([]);
  });

  it('is seen by that supplier only', async () => {
    const stranger = api.as(other.admin, other.id);
    expect((await stranger.get('/market/shared-lists').expect(200)).body.items).toEqual([]);
    await stranger.get(shared()).expect(404);
    await stranger.post(shared('/decide')).send({ accept: true }).expect(404);
    await stranger.post(shared('/end')).expect(404);
    await store().get('/market/shared-lists').expect(403);
    await api.as(other.admin, seller.id).get(shared()).expect(404);
  });
});

describe('looking after the list', () => {
  it('accepting keeps everything in place and tells the store', async () => {
    const before = (await store().get(`/market/custom-suppliers/${supplierId}`).expect(200)).body;
    await supplier().post(shared('/decide')).send({ accept: true }).expect(200);
    const twice = await supplier().post(shared('/decide')).send({ accept: false }).expect(409);
    expect(twice.body.error.code).toBe('ALREADY_DECIDED');
    expect((await store().get(`/market/custom-suppliers/${supplierId}`).expect(200)).body).toEqual(
      before,
    );
    expect((await store().get(path()).expect(200)).body.access).toMatchObject({
      status: 'active',
      acceptedAt: expect.any(String),
    });
    for (const who of [w.contractor.admin, manager])
      expect(await told(who, w.contractor.id, 'supplier.access_decided')).toMatchObject([
        { supplierName: 'Global Service', accepted: 1, customSupplierId: supplierId },
      ]);
  });

  it('shows items, prices and orders, and nothing private of the store', async () => {
    const r = (await supplier().get(shared()).expect(200)).body;
    expect(r.items).toMatchObject([{ id: itemId, name: 'Rice', price: 10000, unitsPerBox: 10 }]);
    expect(r.orders).toHaveLength(2);
    expect(r.orders[0]).toMatchObject({ number: 2, total: 20000, status: 'placed' });
    const all = JSON.stringify(r);
    for (const hidden of ['Secret note', 'owed', 'note', 'autoStockIn', 'starred', 'productId'])
      expect(all).not.toContain(hidden);
  });

  it('a new price counts at once, is told, and leaves placed orders alone', async () => {
    const [i] = (await supplier().get(shared()).expect(200)).body.items;
    const patch = (body: object, version = i.version) =>
      supplier()
        .patch(shared(`/items/${itemId}`))
        .set('If-Match', String(version))
        .send(body);
    await patch({ categoryId: null }).expect(400);
    await patch({}).expect(400);
    const r = await patch({ price: 12000 }).expect(200);
    expect(r.body).toMatchObject({ price: 12000, version: i.version + 1 });
    await patch({ price: 13000 }).expect(409);
    await patch({ supplierName: 'Rice 20 kg' }, r.body.version).expect(200);
    expect(await told(manager, w.contractor.id, 'supplier.price_changed')).toMatchObject([
      { supplierName: 'Global Service', item: 'Rice', from: 10000, to: 12000 },
    ]);
    const s = (await store().get(`/market/custom-suppliers/${supplierId}`).expect(200)).body;
    expect(s.items).toMatchObject([{ price: 12000, supplierName: 'Rice 20 kg' }]);
    const o = await store().get(`/market/custom-suppliers/${supplierId}/orders`).expect(200);
    expect(o.body.items.map((x: { total: number }) => x.total)).toEqual([20000, 20000]);
    const log = await auditFor(itemId, storeCtx());
    expect(log.some((a) => (a.after as { by?: string } | null)?.by === 'Global Service')).toBe(
      true,
    );
  });

  it('reaches only the items of this list', async () => {
    const elsewhere = await newSupplier('Elsewhere');
    const p = await store().post('/market/products').send({ name: 'Oil' }).expect(201);
    const i = await store()
      .post(`/market/custom-suppliers/${elsewhere}/items`)
      .send({ productId: p.body.id })
      .expect(201);
    await supplier()
      .patch(shared(`/items/${i.body.id}`))
      .set('If-Match', '1')
      .send({ price: 1 })
      .expect(404);
  });

  it('links items to the supplier’s own products, by barcode first', async () => {
    const add = async (name: string, barcode?: string) => {
      const p = await store()
        .post('/market/products')
        .send({ name, barcodes: barcode ? [{ barcode, unitsPerScan: 1 }] : [] })
        .expect(201);
      const i = await store()
        .post(`/market/custom-suppliers/${supplierId}/items`)
        .send({ productId: p.body.id, unit: 'box', unitsPerBox: 6, price: 6000 })
        .expect(201);
      return i.body.id as string;
    };
    const own = async (name: string, more = {}) =>
      (
        await supplier()
          .post('/market/products')
          .send({ name, ...more })
          .expect(201)
      ).body.id as string;
    const byCode = await add('Suv 2 L', '8800000000011');
    const byName = await add('Black Tea 100 g');
    const fresh = await add('Dates 1 kg', '8800000000028');
    const water = await own('Water 2 L', {
      anchorPrice: 900,
      barcodes: [{ barcode: '8800000000011', unitsPerScan: 1 }],
    });
    const tea = await own('Black tea 100g');
    const look = async (id: string) =>
      (await supplier().get(shared()).expect(200)).body.items.find(
        (i: { id: string }) => i.id === id,
      );
    expect(await look(byCode)).toMatchObject({
      linkedBy: 'barcode',
      product: { id: water, name: 'Water 2 L', price: 900 },
    });
    expect(await look(byName)).toMatchObject({ product: null, suggestion: { id: tea } });
    expect(await look(fresh)).toMatchObject({ product: null, suggestion: null });

    const link = (id: string, productId: string | null) =>
      supplier()
        .put(shared(`/items/${id}/product`))
        .send({ productId });
    await link(byName, tea).expect(200);
    expect(await look(byName)).toMatchObject({ linkedBy: 'person', product: { id: tea } });
    await link(byCode, null).expect(200);
    expect(await look(byCode)).toMatchObject({ linkedBy: null, product: null, suggestion: null });
    // Only its own products, and only items of this list.
    const mine = await store().post('/market/products').send({ name: 'Store only' }).expect(201);
    await link(byName, mine.body.id).expect(404);
    await link('00000000-0000-4000-8000-0000000000aa', tea).expect(404);
    await supplier()
      .put(shared(`/items/${byName}/product`))
      .send({})
      .expect(400);
    await api
      .as(other.admin, other.id)
      .put(shared(`/items/${byName}/product`))
      .send({ productId: null })
      .expect(404);

    // Added as new: hidden, with no price, so this store's price is not shown to others.
    const made = await supplier()
      .post(shared(`/items/${fresh}/product`))
      .expect(201);
    const p = await supplier().get(`/market/products/${made.body.productId}`).expect(200);
    expect(p.body).toMatchObject({
      name: 'Dates 1 kg',
      hidden: true,
      anchorPrice: null,
      caseQuantity: 6,
      barcodes: [{ barcode: '8800000000028' }],
    });
    const twice = await supplier()
      .post(shared(`/items/${fresh}/product`))
      .expect(409);
    expect(twice.body.error.code).toBe('ALREADY_LINKED');
    // The store's page is as it was.
    const s = (await store().get(`/market/custom-suppliers/${supplierId}`).expect(200)).body;
    expect(JSON.stringify(s)).not.toContain('Water 2 L');
  });

  it('the store still orders as before, and the supplier hears of it', async () => {
    const o = (await order()).body;
    await store()
      .patch(`/market/custom-supplier-orders/${o.id}`)
      .set('If-Match', String(o.version))
      .send({ cancelled: true })
      .expect(200);
    expect(await told(seller.admin, seller.id, 'order.shared')).toMatchObject([
      { accessId, number: 3, what: 'placed', pickupOn },
      { accessId, number: 3, what: 'cancelled' },
    ]);
  });
});

describe('ending it', () => {
  it('the store takes it back; the page stays as it is that day', async () => {
    await api.as(manager, w.contractor.id).post(`${path()}/end`).expect(403);
    await store().post(`${path()}/end`).expect(200);
    await store().post(`${path()}/end`).expect(404);
    await supplier().get(shared()).expect(404);
    expect((await supplier().get('/market/shared-lists').expect(200)).body.items).toEqual([]);
    expect(await told(seller.admin, seller.id, 'supplier.access_ended')).toHaveLength(1);
    const s = (await store().get(`/market/custom-suppliers/${supplierId}`).expect(200)).body;
    expect(s.archived).toBe(false);
    expect(s.items).toHaveLength(4);
    expect(s.items[0]).toMatchObject({ id: itemId, price: 12000 });
    const log = await auditFor(accessId, storeCtx());
    expect(log.map((a) => a.action).sort()).toEqual([
      'custom_supplier_access.accept',
      'custom_supplier_access.end',
      'custom_supplier_access.offer',
    ]);
  });

  it('the supplier can decline, or stop later', async () => {
    const offer = async () =>
      (await store().post(path()).send({ organizationId: seller.id }).expect(201)).body.access.id;
    accessId = await offer();
    await supplier().post(shared('/end')).expect(409);
    await supplier().post(shared('/decide')).send({ accept: false }).expect(200);
    expect((await store().get(path()).expect(200)).body).toEqual({ access: null });
    accessId = await offer();
    await supplier().post(shared('/decide')).send({ accept: true }).expect(200);
    await supplier().post(shared('/end')).expect(200);
    expect((await store().get(path()).expect(200)).body).toEqual({ access: null });
    expect(await told(w.contractor.admin, w.contractor.id, 'supplier.access_ended')).toMatchObject([
      { supplierName: 'Global Service' },
    ]);
  });

  it('a supplier moved over the old way gets the same page back', async () => {
    const id = await newSupplier('Old move');
    await ownerDb().$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${w.contractor.id}, true)`;
      await tx.customSupplier.update({
        where: { id },
        data: { archivedAt: new Date(), mergedIntoOrgId: other.id },
      });
    });
    await store().post(path(id)).send({ organizationId: other.id }).expect(201);
    expect((await store().get(`/market/custom-suppliers/${id}`).expect(200)).body).toMatchObject({
      archived: false,
      mergedInto: null,
    });
  });
});
