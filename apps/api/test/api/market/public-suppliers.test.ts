/**
 * Decided 2026-12-22 (owner): a store makes a Manual supplier public; another store finds it by
 * name and adds its own copy, with the items as its own.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { backfillSupplierStores } from '../../../src/market/supplier-stores-backfill';
import { newKey } from '../../../src/storage/storage-keys';
import { StorageService } from '../../../src/storage/storage.service';
import { Api, createTestApp, PNG, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let ownerAdmin: Session;
let friendAdmin: Session;
let cashier: Session;
let ownerId: string;
let friendId: string;
let supplierId: string;
let friendOil: string;
let copyId: string;
const owner = () => api.as(ownerAdmin, ownerId);
const friend = () => api.as(friendAdmin, friendId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  ownerAdmin = await api.register('Owner Admin');
  friendAdmin = await api.register('Friend Admin');
  ownerId = await api.createOrganization(ownerAdmin, 'Halal Mart', 'contractor');
  friendId = await api.createOrganization(friendAdmin, 'Friend Mart', 'contractor');
  cashier = await api.hireEmployee(friendId, friendAdmin, 'Cashier');
  supplierId = (
    await owner()
      .post('/market/custom-suppliers')
      .send({ name: 'KB Halal', phone: '010-1234-5678' })
      .expect(201)
  ).body.id;
  const rice = (
    await owner()
      .post('/market/products')
      .send({
        name: 'Basmati rice 5 kg',
        caseQuantity: 4,
        barcodes: [{ barcode: '8801234500017' }],
      })
      .expect(201)
  ).body.id;
  const oil = (
    await owner()
      .post('/market/products')
      .send({ name: 'Sunflower oil 1 L', barcodes: [{ barcode: '8801234500024' }] })
      .expect(201)
  ).body.id;
  // The rice has a picture in storage.
  const key = newKey(ownerId, 'product', 'jpg');
  await app.get(StorageService).put(key, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
  await asOwner({ organizationId: ownerId, userId: ownerAdmin.userId }, (tx) =>
    tx.product.update({ where: { id: rice }, data: { imageUrl: key } }),
  );
  await owner()
    .post(`/market/custom-suppliers/${supplierId}/items`)
    .send({ productId: rice, price: 52_000 })
    .expect(201);
  await owner()
    .post(`/market/custom-suppliers/${supplierId}/items`)
    .send({ productId: oil, supplierName: 'Масло 1 л', unit: 'piece', price: 4_500 })
    .expect(201);
  // The friend already sells the oil, under its own name.
  friendOil = (
    await friend()
      .post('/market/products')
      .send({ name: 'Oil (ours)', barcodes: [{ barcode: '8801234500024' }] })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

const search = (q: string) => friend().get('/market/public-suppliers').query({ q });

describe('public Manual suppliers', () => {
  it('stays private until the owner makes it public', async () => {
    expect((await search('kb').expect(200)).body.items).toEqual([]);
    const s = await owner().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    expect(s.body.public).toBe(false);
    const r = await owner()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', String(s.body.version))
      .send({ public: true })
      .expect(200);
    expect(r.body.public).toBe(true);
    // Decided 2026-12-26: its logo shows in search and comes along with a copy.
    await owner()
      .post(`/market/custom-suppliers/${supplierId}/logo`)
      .attach('file', PNG, 'logo.png')
      .expect(200);
  });

  it('is found by name from another store, not by its owner', async () => {
    const r = await search('kb hal').expect(200);
    expect(r.body.items).toEqual([
      {
        id: supplierId,
        name: 'KB Halal',
        logoUrl: expect.any(String),
        phone: '010-1234-5678',
        note: null,
        sharedBy: 'Halal Mart',
        itemCount: 2,
        storeCount: 1,
        addedAs: null,
      },
    ]);
    const own = await owner().get('/market/public-suppliers').query({ q: 'kb' }).expect(200);
    expect(own.body.items).toEqual([]);
    await search('k'.repeat(81)).expect(400);
    await api.as(cashier, friendId).get('/market/public-suppliers').query({ q: 'kb' }).expect(403);
  });

  it('is listed without searching: most items first, then most stores (owner, 2026-12-29)', async () => {
    const list = (query: object = {}) => friend().get('/market/public-suppliers').query(query);
    const make = async (name: string, items: number, addedBy: number) => {
      const id = (await owner().post('/market/custom-suppliers').send({ name }).expect(201)).body
        .id as string;
      for (let i = 0; i < items; i += 1) {
        const product = (
          await owner()
            .post('/market/products')
            .send({ name: `${name} ${i}` })
            .expect(201)
        ).body.id;
        await owner()
          .post(`/market/custom-suppliers/${id}/items`)
          .send({ productId: product })
          .expect(201);
      }
      await asOwner({ organizationId: ownerId, userId: ownerAdmin.userId }, (tx) =>
        tx.customSupplier.update({
          where: { id },
          data: { isPublic: true, publicAt: new Date(), addedCount: addedBy },
        }),
      );
      return id;
    };
    const ids = [
      await make('A few', 1, 0),
      await make('B few, many stores', 1, 5),
      await make('C most', 3, 0),
    ];
    const names = (b: { items: { name: string }[] }) => b.items.map((i) => i.name);
    const order = ['C most', 'KB Halal', 'B few, many stores', 'A few'];
    const r = await list().expect(200);
    expect(names(r.body)).toEqual(order);
    expect(r.body.items.map((i: { storeCount: number }) => i.storeCount)).toEqual([1, 1, 6, 1]);
    expect(r.body.nextCursor).toBeNull();
    // Page by page gives the same list.
    const first = (await list({ limit: 3 }).expect(200)).body;
    const rest = (await list({ limit: 3, cursor: first.nextCursor }).expect(200)).body;
    expect([...names(first), ...names(rest)]).toEqual(order);
    expect(rest.nextCursor).toBeNull();
    await asOwner({ organizationId: ownerId, userId: ownerAdmin.userId }, (tx) =>
      tx.customSupplier.updateMany({ where: { id: { in: ids } }, data: { isPublic: false } }),
    );
  });

  it("never opens or changes the owner's supplier from another store", async () => {
    await friend().get(`/market/custom-suppliers/${supplierId}`).expect(404);
    await friend()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', '1')
      .send({ name: 'Mine now' })
      .expect(404);
  });

  it('adds a copy: its items come whole, make no product, and have no prices', async () => {
    await api.as(cashier, friendId).post(`/market/public-suppliers/${supplierId}/add`).expect(403);
    const r = await friend().post(`/market/public-suppliers/${supplierId}/add`).expect(201);
    expect(r.body).toMatchObject({ name: 'KB Halal', items: 2, linked: 1, newProducts: 0 });
    copyId = r.body.customSupplierId;
    const copy = await friend().get(`/market/custom-suppliers/${copyId}`).expect(200);
    expect(copy.body).toMatchObject({ name: 'KB Halal', phone: '010-1234-5678', public: false });
    expect(copy.body.logoUrl).toEqual(expect.any(String));
    const items = (
      copy.body.items as {
        productId: string;
        name: string;
        unit: string;
        unitsPerBox: number;
        price: number | null;
      }[]
    )
      .map((i) => [i.name, i.unit, i.unitsPerBox, i.price])
      .sort();
    expect(items).toEqual([
      ['Basmati rice 5 kg', 'box', 4, null],
      ['Oil (ours)', 'piece', 1, null],
    ]);
    // Issue 209: the rice is the supplier's item with its barcode and its own copy of the picture;
    // the friend's products do not change.
    const riceLine = (
      copy.body.items as {
        name: string;
        productId: string | null;
        barcode: string;
        imageKey: string;
      }[]
    ).find((i) => i.name === 'Basmati rice 5 kg')!;
    expect(riceLine).toMatchObject({ productId: null, barcode: '8801234500017' });
    expect(riceLine.imageKey.startsWith(`${friendId}.product.`)).toBe(true);
    const products = await asOwner({ organizationId: friendId, userId: null }, (tx) =>
      tx.product.findMany({ where: { organizationId: friendId }, select: { name: true } }),
    );
    expect(products).toEqual([{ name: 'Oil (ours)' }]);
    // The oil is the friend's own item, not a new one.
    const oils = await asOwner({ organizationId: friendId, userId: null }, (tx) =>
      tx.product.count({
        where: { organizationId: friendId, barcodes: { some: { barcode: '8801234500024' } } },
      }),
    );
    expect(oils).toBe(1);
    const oilLine = (
      copy.body.items as { productId: string; name: string; supplierName: string | null }[]
    ).find((i) => i.name === 'Oil (ours)');
    expect(oilLine?.productId).toBe(friendOil);
    // The supplier's own name for it comes along (issue 164).
    expect(oilLine?.supplierName).toBe('Масло 1 л');
    const audit = await asOwner({ organizationId: friendId, userId: null }, (tx) =>
      tx.auditLog.count({
        where: { organizationId: friendId, action: 'custom_supplier.add_public' },
      }),
    );
    expect(audit).toBe(1);
  });

  it('counts copies made before the count was kept, once, with a dry run first', async () => {
    const count = () =>
      asOwner({ organizationId: ownerId, userId: ownerAdmin.userId }, (tx) =>
        tx.customSupplier.findUniqueOrThrow({
          where: { id: supplierId },
          select: { addedCount: true, version: true },
        }),
      );
    const { version } = await count();
    await asOwner({ organizationId: ownerId, userId: ownerAdmin.userId }, (tx) =>
      tx.customSupplier.update({ where: { id: supplierId }, data: { addedCount: 0 } }),
    );
    expect(await backfillSupplierStores({ dryRun: true })).toEqual({ copied: 1, raised: 1 });
    expect((await count()).addedCount).toBe(0);
    expect(await backfillSupplierStores()).toEqual({ copied: 1, raised: 1 });
    expect(await count()).toEqual({ addedCount: 1, version });
    expect(await backfillSupplierStores()).toEqual({ copied: 1, raised: 0 });
  });

  it('is added once; search shows it is already added', async () => {
    const again = await friend().post(`/market/public-suppliers/${supplierId}/add`).expect(409);
    // This store is counted now; the owner's record is otherwise as it was.
    expect((await search('kb').expect(200)).body.items[0]).toMatchObject({
      storeCount: 2,
      addedAs: copyId,
    });
    expect(again.body.code ?? again.body.error?.code).toBe('ALREADY_ADDED');
    expect((await search('kb').expect(200)).body.items[0].addedAs).toBe(copyId);
  });

  it("the copy is the store's alone, and private again means not found", async () => {
    const s = await owner().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    await owner()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', String(s.body.version))
      .send({ name: 'KB Halal Foods', public: false })
      .expect(200);
    expect((await friend().get(`/market/custom-suppliers/${copyId}`).expect(200)).body.name).toBe(
      'KB Halal',
    );
    expect((await search('kb').expect(200)).body.items).toEqual([]);
    await friend().post(`/market/public-suppliers/${supplierId}/add`).expect(404);
    await friend().post('/market/public-suppliers/not-a-uuid/add').expect(400);
  });
});
