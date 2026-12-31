/**
 * Decided 2026-12-30 (owner, issue 209): "haydar.store must never create store products by itself,
 * and Manual Supplier catalog items must not add to or change stock products."
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detachSupplierOnlyProducts } from '../../../src/market/supplier-only-cleanup';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

const dayFrom = (n: number) => addDays(localDate('Asia/Seoul'), n);

let app: INestApplication;
let api: Api;
let admin: Session;
let cashier: Session;
let other: Session;
let dist: Session;
let storeId: string;
let otherId: string;
let distId: string;
let supplierId: string;
const store = () => api.as(admin, storeId);
const items = (id = supplierId) => `/market/custom-suppliers/${id}/items`;

const addProduct = async (name: string, barcodes: string[], more = {}) =>
  (
    await store()
      .post('/market/products')
      .send({ name, barcodes: barcodes.map((barcode) => ({ barcode })), ...more })
      .expect(201)
  ).body.id as string;
const productCount = () =>
  asOwner({ organizationId: storeId, userId: null }, (tx) =>
    tx.product.count({ where: { organizationId: storeId, deletedAt: null } }),
  );
const list = async (id = supplierId) =>
  (await store().get(`/market/custom-suppliers/${id}`).expect(200)).body as {
    posName: string | null;
    items: {
      id: string;
      productId: string | null;
      name: string;
      supplierName: string | null;
      barcode: string | null;
      productCode: string | null;
      stockStatus: string;
      price: number | null;
      version: number;
      categoryId: string | null;
      archived: boolean;
    }[];
  };
const named = async (name: string, id = supplierId) =>
  (await list(id)).items.find((i) => (i.supplierName ?? i.name) === name)!;
const newSupplier = async (name: string) =>
  (await store().post('/market/custom-suppliers').send({ name }).expect(201)).body.id as string;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  other = await api.register('Other Admin');
  dist = await api.register('Dist Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
  distId = await api.createOrganization(dist, 'Wholesale', 'distributor');
  cashier = await api.hireEmployee(storeId, admin, 'Cashier');
  supplierId = await newSupplier('Jcoop Global');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('an item without a product', () => {
  it('has its own name, barcode, code, sizes and prices, and makes no product', async () => {
    const r = await store()
      .post(items())
      .send({
        supplierName: 'Сливки Миллак Голд',
        barcodes: [{ barcode: '4600000000017' }],
        productCode: 'J-1001',
        unit: 'box',
        unitsPerBox: 12,
        price: 24_000,
        piecePrice: 2_100,
        alsoByPiece: true,
      })
      .expect(201);
    expect(r.body).toMatchObject({
      productId: null,
      name: 'Сливки Миллак Голд',
      supplierName: 'Сливки Миллак Голд',
      barcode: '4600000000017',
      productCode: 'J-1001',
      unitsPerBox: 12,
      price: 24_000,
      piecePrice: 2_100,
      alsoByPiece: true,
      archived: false,
    });
    expect(await productCount()).toBe(0);
    expect((await store().get('/market/products').expect(200)).body.items).toEqual([]);
    const stock = await store().get('/market/stock/status').expect(200);
    expect(JSON.stringify(stock.body)).not.toContain('Миллак');
  });

  it('needs a name, is listed once, and is for admins', async () => {
    await store().post(items()).send({ price: 100 }).expect(400);
    await store()
      .post(items())
      .send({ supplierName: 'X', barcodes: [{ barcode: '' }] })
      .expect(400);
    const again = await store()
      .post(items())
      .send({ supplierName: 'Cream', barcodes: [{ barcode: '4600000000017' }] })
      .expect(409);
    expect(again.body.error.code).toBe('ITEM_LISTED');
    await api.as(cashier, storeId).post(items()).send({ supplierName: 'X' }).expect(403);
    await api.as(other, otherId).post(items()).send({ supplierName: 'X' }).expect(404);
  });

  it('links to the one product with its barcode, and never changes that product', async () => {
    const rice = await addProduct('Basmati 5 kg', ['8801234500017']);
    const r = await store()
      .post(items())
      .send({ supplierName: 'РИС', barcodes: [{ barcode: '8801234500017' }] })
      .expect(201);
    expect(r.body).toMatchObject({ productId: rice, name: 'Basmati 5 kg', supplierName: 'РИС' });
    await store()
      .patch(`${items()}/${r.body.id}`)
      .set('If-Match', String(r.body.version))
      .send({ supplierName: 'РИС 5 кг', price: 9_000 })
      .expect(200);
    const p = (await store().get(`/market/products/${rice}`).expect(200)).body;
    expect(p).toMatchObject({ name: 'Basmati 5 kg', version: 1 });
  });

  it('does not link without a barcode, by a short one, or when two products fit', async () => {
    await addProduct('no', ['3333']);
    const a = await addProduct('Tea box', ['4600000000024']);
    const b = await addProduct('Tea pack', ['4600000000031']);
    const add = async (supplierName: string, barcodes: string[]) =>
      (
        await store()
          .post(items())
          .send({ supplierName, barcodes: barcodes.map((barcode) => ({ barcode })) })
          .expect(201)
      ).body.productId;
    expect(await add('Чай лимон', ['3333'])).toBeNull();
    expect(await add('Без кода', [])).toBeNull();
    expect(await add('Чай', ['4600000000024', '4600000000031'])).toBeNull();
    // A person can say which one it is, and take it back: nothing about the item is lost.
    const tea = await named('Чай');
    const linked = await store()
      .patch(`${items()}/${tea.id}`)
      .set('If-Match', String(tea.version))
      .send({ productId: b })
      .expect(200);
    expect(linked.body).toMatchObject({ productId: b, name: 'Tea pack', supplierName: 'Чай' });
    const back = await store()
      .patch(`${items()}/${tea.id}`)
      .set('If-Match', String(linked.body.version))
      .send({ productId: null })
      .expect(200);
    expect(back.body).toMatchObject({ productId: null, name: 'Чай', barcode: '4600000000024' });
    await store()
      .patch(`${items()}/${tea.id}`)
      .set('If-Match', String(back.body.version))
      .send({ supplierName: null })
      .expect(400);
    const rice = (await named('РИС 5 кг')).productId;
    const taken = await store()
      .patch(`${items()}/${tea.id}`)
      .set('If-Match', String(back.body.version))
      .send({ productId: rice })
      .expect(409);
    expect(taken.body.error.code).toBe('ITEM_LISTED');
    expect(a).not.toBe(b);
  });

  it('taking the link off a product’s item keeps the name, code and barcode it showed', async () => {
    const oil = await addProduct('Sunflower oil', ['8801234500024'], { productCode: 'OIL1' });
    const r = await store().post(items()).send({ productId: oil }).expect(201);
    const back = await store()
      .patch(`${items()}/${r.body.id}`)
      .set('If-Match', String(r.body.version))
      .send({ productId: null })
      .expect(200);
    expect(back.body).toMatchObject({
      productId: null,
      name: 'Sunflower oil',
      barcode: '8801234500024',
      productCode: 'OIL1',
    });
  });

  it('is linked once the store gets a product with its barcode', async () => {
    const before = await named('Сливки Миллак Голд');
    expect(before.productId).toBeNull();
    const cream = await addProduct('Millac Gold cream', []);
    expect((await named('Сливки Миллак Голд')).productId).toBeNull();
    await store()
      .post(`/market/products/${cream}/barcodes`)
      .send({ barcode: '4600000000017' })
      .expect(201);
    const after = await named('Сливки Миллак Голд');
    expect(after).toMatchObject({ productId: cream, name: 'Millac Gold cream', price: 24_000 });
    const audit = await auditFor(after.id, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toContain('custom_supplier_item.link');
  });
});

describe('scanning the barcode of an item without a product', () => {
  it('finds it on the supplier’s list to order, for people who order', async () => {
    const at = (code: string) => `/market/barcodes/${code}/offers`;
    const { id } = (
      await store()
        .post(items())
        .send({
          supplierName: 'Скан Морс 1 л',
          barcodes: [{ barcode: '036000291452' }],
          unit: 'box',
          unitsPerBox: 6,
          price: 9_000,
        })
        .expect(201)
    ).body;
    const before = await productCount();
    // Phones report a UPC-A label as EAN-13 with a 0 in front.
    for (const code of ['036000291452', '0036000291452']) {
      const r = await store().get(at(code)).expect(200);
      expect(r.body).toMatchObject({
        name: 'Скан Морс 1 л',
        manual: [{ supplier: { id: supplierId }, itemId: id, price: 9_000, unitsPerBox: 6 }],
      });
    }
    expect(await productCount()).toBe(before);
    await store().get(at('9999999999994')).expect(404);
    await api.as(cashier, storeId).get(at('036000291452')).expect(403);
    await api.as(other, otherId).get(at('036000291452')).expect(404);
    await api.http.get(`/api/v1${at('036000291452')}`).expect(401);
  });
});

describe('importing a price list', () => {
  let importId: string;
  const send = (rows: object[]) =>
    store()
      .post(`${items(importId)}/import`)
      .send({ items: rows });
  const rows = [
    { name: 'Гречка 800 г', barcodes: [{ barcode: '4600000001014' }], price: 1_500, unit: 'piece' },
    { name: 'Halva', productCode: 'H-7', category: 'Sweets', unitsPerBox: 20, price: 40_000 },
    { name: 'Loose tea', category: 'sweets' },
  ];

  it('adds, then changes nothing the second time, then updates; never a product', async () => {
    importId = await newSupplier('Assorty');
    const before = await productCount();
    const first = await send(rows).expect(200);
    expect(first.body).toMatchObject({ added: 3, updated: 0, unchanged: 0, linked: 0 });
    const halva = await named('Halva', importId);
    expect(halva).toMatchObject({ productCode: 'H-7', price: 40_000, productId: null });
    // The category was made once, whatever its letter case.
    expect(halva.categoryId).toEqual(expect.any(String));
    expect((await named('Loose tea', importId)).categoryId).toBe(halva.categoryId);

    const again = await send(rows).expect(200);
    expect(again.body).toMatchObject({ added: 0, updated: 0, unchanged: 3 });
    // By code, with a new name and price; what the row leaves out stays.
    const third = await send([{ name: 'Halva 500 g', productCode: 'H-7', price: 42_000 }]).expect(
      200,
    );
    expect(third.body).toMatchObject({ added: 0, updated: 1 });
    expect(await named('Halva 500 g', importId)).toMatchObject({
      id: halva.id,
      price: 42_000,
      categoryId: halva.categoryId,
    });
    expect(await productCount()).toBe(before);
  });

  it('links a row to the product with its barcode and leaves that product as it is', async () => {
    const id = await addProduct('Buckwheat', ['4600000001021']);
    const r = await send([
      { name: 'Гречка новая', barcodes: [{ barcode: '4600000001021' }], price: 1_700 },
    ]).expect(200);
    expect(r.body).toMatchObject({ added: 1, linked: 1 });
    expect(r.body.items[0].productId).toBe(id);
    expect((await store().get(`/market/products/${id}`).expect(200)).body).toMatchObject({
      name: 'Buckwheat',
      version: 1,
    });
  });

  it('refuses two rows for one item, and other people', async () => {
    const r = await send([{ name: 'Halva 500 g' }, { name: 'halva 500 G' }]).expect(400);
    expect(JSON.stringify(r.body)).toContain('items.1.name');
    await send([]).expect(400);
    const path = `${items(importId)}/import`;
    await api
      .as(cashier, storeId)
      .post(path)
      .send({ items: [{ name: 'X' }] })
      .expect(403);
    await api
      .as(other, otherId)
      .post(path)
      .send({ items: [{ name: 'X' }] })
      .expect(404);
  });
});

describe('orders and the POS warning', () => {
  let orderId: string;
  const pickupOn = dayFrom(1);

  it('says what is not registered once the store names its POS', async () => {
    expect((await list()).posName).toBeNull();
    expect((await named('Без кода')).stockStatus).toBe('not_in_products');
    expect((await named('РИС 5 кг')).stockStatus).toBe('registered');
    await api
      .as(cashier, storeId)
      .put('/market/stock/settings')
      .send({ posName: 'UP Solution' })
      .expect(403);
    const early = await store()
      .put('/market/stock/pos-products')
      .send({ products: [{ barcode: '8801234500017' }] })
      .expect(422);
    expect(early.body.error.code).toBe('NO_POS');
    const s = await store()
      .put('/market/stock/settings')
      .send({ posName: 'UP Solution' })
      .expect(200);
    expect(s.body.posName).toBe('UP Solution');
    expect((await named('Без кода')).stockStatus).toBe('not_in_pos');
    // Not a price, not a movement: this product may only be there because of a supplier's list.
    expect((await named('РИС 5 кг')).stockStatus).toBe('not_in_pos');
  });

  it('an unlinked item is ordered as usual, by the piece too', async () => {
    const loose = await named('Без кода');
    const rice = await named('РИС 5 кг');
    const cream = await named('Сливки Миллак Голд');
    const o = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({
        pickupOn,
        lines: [
          { itemId: loose.id, quantity: 2 },
          { itemId: rice.id, quantity: 1 },
          { itemId: cream.id, quantity: 5, unit: 'piece' },
        ],
      })
      .expect(201);
    orderId = o.body.id;
    expect(o.body.posName).toBe('UP Solution');
    expect(
      o.body.lines.map((l: { name: string; stockStatus: string; productId: string | null }) => [
        l.name,
        l.stockStatus,
        l.productId,
      ]),
    ).toEqual([
      ['Без кода', 'not_in_pos', null],
      ['РИС 5 кг', 'not_in_pos', rice.productId],
      ['Сливки Миллак Голд', 'not_in_pos', cream.productId],
    ]);
    // The supplier's page of the order says nothing about the store's POS.
    const link = o.body.sharePath.replace('/o/', '');
    const open = await api.http.get(`/api/v1/public/custom-orders/${link}`).expect(200);
    expect(JSON.stringify(open.body)).not.toMatch(/stockStatus|posName|UP Solution/);
  });

  it('the sync’s report clears the warning; it never makes a product', async () => {
    const before = await productCount();
    const report = (products: object[]) =>
      store().put('/market/stock/pos-products').send({ products });
    const r = await report([{ barcode: '8801234500017' }, { barcode: '999999999999' }]).expect(200);
    expect(r.body).toEqual({ registered: 1, already: 0, unknown: ['999999999999'] });
    const twice = await report([{ barcode: '8801234500017' }]).expect(200);
    expect(twice.body).toEqual({ registered: 0, already: 1, unknown: [] });
    expect(await productCount()).toBe(before);
    expect((await named('РИС 5 кг')).stockStatus).toBe('registered');

    const seen = (await store().get('/market/stock/unregistered').expect(200)).body;
    expect(seen.posName).toBe('UP Solution');
    expect(seen.items.map((i: { name: string }) => i.name).sort()).toEqual([
      'Без кода',
      'Сливки Миллак Голд',
    ]);
    expect(seen.items[0].seen[0]).toMatchObject({
      kind: 'manual_order',
      id: orderId,
      supplier: { name: 'Jcoop Global' },
      date: pickupOn,
    });
    await report([]).expect(400);
    await report([{ barcode: '1', productId: storeId }]).expect(400);
    await api
      .as(cashier, storeId)
      .put('/market/stock/pos-products')
      .send({ products: [{ barcode: '1' }] })
      .expect(403);
    await api.as(dist, distId).get('/market/stock/unregistered').expect(403);
    expect(
      (await api.as(other, otherId).get('/market/stock/unregistered').expect(200)).body.items,
    ).toEqual([]);
  });

  it('receiving takes only real products into stock; the rest counts as owed', async () => {
    const o = (await store().get(`/market/custom-supplier-orders/${orderId}`).expect(200)).body;
    const before = await productCount();
    const done = await store()
      .post(`/market/custom-supplier-orders/${orderId}/receive`)
      .set('If-Match', String(o.version))
      .send({ lines: [] })
      .expect(200);
    expect(done.body.status).toBe('received');
    expect(done.body.lines.map((l: { receivedPieces: number }) => l.receivedPieces)).toEqual([
      2, 1, 5,
    ]);
    // 1 rice at 9,000 and 5 pieces of cream at 2,100; the item without a price adds nothing.
    expect(done.body.owed).toBe(19_500);
    const moves = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.stockMovement.findMany({ where: { refId: orderId }, select: { quantity: true } }),
    );
    expect(moves.map((m) => m.quantity).sort()).toEqual([1, 5]);
    expect(await productCount()).toBe(before);
  });

  it('with a POS, a delivery makes no new product either', async () => {
    const link = await store().post(`/organizations/${distId}/applications`).expect(201);
    await api.as(dist, distId).post(`/applications/${link.body.id}/approve`).expect(200);
    const theirs = (
      await api
        .as(dist, distId)
        .post('/market/products')
        .send({ name: 'Dates 1 kg', anchorPrice: 7_000, barcodes: [{ barcode: '6281000000014' }] })
        .expect(201)
    ).body.id;
    const draft = await api
      .as(dist, distId)
      .put(`/deliveries/${storeId}/${dayFrom(0)}`)
      .send({ lines: [{ productId: theirs, deliveredQuantity: 3 }] })
      .expect(200);
    const deliveryId = draft.body.id;
    await api.as(dist, distId).post(`/deliveries/${deliveryId}/complete`).expect(200);
    const path = `/market/stock/receive-delivery/${deliveryId}`;
    const preview = (await store().get(path).expect(200)).body;
    expect(preview).toMatchObject({ canCreate: false, posName: 'UP Solution' });
    expect(preview.lines[0]).toMatchObject({ match: null, stockStatus: 'not_in_pos' });
    const refused = await store()
      .post(path)
      .send({ lines: [{ supplierProductId: theirs, create: true }] })
      .expect(422);
    expect(refused.body.error.code).toBe('REGISTER_IN_POS');
    const seen = (await store().get('/market/stock/unregistered').expect(200)).body.items;
    expect(seen.find((i: { name: string }) => i.name === 'Dates 1 kg')).toMatchObject({
      barcode: '6281000000014',
      seen: [{ kind: 'delivery', id: deliveryId, supplier: { name: 'Wholesale' } }],
    });
  });
});

describe('the clean-up of supplier-only products', () => {
  let koreta: string;
  let junk: string;
  let priced: string;
  let known: string;
  const run = (more = {}) => detachSupplierOnlyProducts({ storeId, ...more });
  const mine = <T extends { suppliers: string[] }>(l: T[]) =>
    l.filter((p) => p.suppliers.includes('Koreta'));

  beforeAll(async () => {
    koreta = await newSupplier('Koreta');
    junk = await addProduct('Imported jam', ['4600000002011'], { productCode: 'K-5' });
    priced = await addProduct('Priced jam', ['4600000002028'], { anchorPrice: 5_000 });
    known = await addProduct('POS jam', ['4600000002035']);
    for (const productId of [junk, priced, known])
      await store().post(items(koreta)).send({ productId, price: 3_000 }).expect(201);
    await store()
      .put('/market/stock/pos-products')
      .send({ products: [{ productId: known }] })
      .expect(200);
  });

  it('only reports at first, with why the others stay', async () => {
    const r = await run();
    expect(r.applied).toBe(false);
    expect(mine(r.detach)).toEqual([
      { id: junk, name: 'Imported jam', barcodes: ['4600000002011'], suppliers: ['Koreta'] },
    ]);
    expect(mine(r.skipped).map((p) => [p.name, p.why])).toEqual([
      ['POS jam', ['in the POS']],
      ['Priced jam', ['product_prices']],
    ]);
    // Received into stock earlier in this file: it has history.
    expect(r.skipped.find((p) => p.name === 'Millac Gold cream')?.why).toEqual(
      expect.arrayContaining(['stock_movements']),
    );
    expect((await named('Imported jam', koreta)).productId).toBe(junk);
    expect((await run({ createdBefore: '2020-01-01T00:00:00Z' })).detach).toEqual([]);
  });

  it('refuses another kind of organization, and to write before the POS has reported', async () => {
    await expect(detachSupplierOnlyProducts({ storeId: distId })).rejects.toThrow('not a store');
    await expect(detachSupplierOnlyProducts({ storeId: otherId, apply: true })).rejects.toThrow(
      'POS sync has not said',
    );
  });

  it('applied: the supplier’s item stays whole and the product leaves the stock lists', async () => {
    const was = await named('Imported jam', koreta);
    const before = await productCount();
    const r = await run({ apply: true });
    expect(r.applied).toBe(true);
    expect(await productCount()).toBe(before - r.detach.length);
    expect(await named('Imported jam', koreta)).toMatchObject({
      id: was.id,
      productId: null,
      barcode: '4600000002011',
      productCode: 'K-5',
      price: 3_000,
      archived: false,
      stockStatus: 'not_in_pos',
    });
    await store().get(`/market/products/${junk}`).expect(404);
    // Nothing was deleted, and both changes are in the log.
    const row = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.product.findUnique({ where: { id: junk }, include: { barcodes: true } }),
    );
    expect(row).toMatchObject({ name: 'Imported jam', barcodes: [{ barcode: '4600000002011' }] });
    expect(row?.supplierOnlyAt).toBeInstanceOf(Date);
    const audit = await auditFor(junk, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toContain('product.supplier_only');
    // It can still be ordered, and running again finds nothing.
    await store()
      .post(`/market/custom-suppliers/${koreta}/orders`)
      .send({ pickupOn: dayFrom(1), lines: [{ itemId: was.id, quantity: 1 }] })
      .expect(201);
    expect((await run({ apply: true })).detach).toEqual([]);
  });

  it('when the POS gets it, the sync’s new product takes the barcode and the item', async () => {
    const real = await addProduct('Jam 500 g', ['4600000002011']);
    expect(real).not.toBe(junk);
    const item = (await list(koreta)).items.find((i) => i.supplierName === 'Imported jam')!;
    expect(item).toMatchObject({ productId: real, name: 'Jam 500 g' });
    await store()
      .put('/market/stock/pos-products')
      .send({ products: [{ productId: real }] })
      .expect(200);
    const seen = (await store().get('/market/stock/unregistered').expect(200)).body.items;
    expect(seen.map((i: { barcode: string }) => i.barcode)).not.toContain('4600000002011');
  });
});
