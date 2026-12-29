/**
 * Decided 2026-12-13 (owner): custom suppliers. A store keeps a private supplier with no Haydar
 * account (e.g. a big wholesaler) and the list of its own items it buys there. Only that store
 * sees it, and only its admins change it.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, PNG, type Session } from '../../helpers/app';
import { loadProductImageKeys } from '../../../src/storage/product-thumb-backfill';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let worker: Session;
let storeId: string;
let otherAdmin: Session;
let otherId: string;
let distAdmin: Session;
let distId: string;
let riceId: string;
let oilId: string;
let supplierId: string;
const store = () => api.as(admin, storeId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Store Admin');
  distAdmin = await api.register('Dist Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  distId = await api.createOrganization(distAdmin, 'Wholesale', 'distributor');
  worker = await api.hireEmployee(storeId, admin, 'Cashier');
  riceId = (
    await store()
      .post('/market/products')
      .send({
        name: 'Basmati rice 5 kg',
        caseQuantity: 4,
        barcodes: [{ barcode: '8801234500017' }],
      })
      .expect(201)
  ).body.id;
  oilId = (
    await store()
      .post('/market/products')
      .send({ name: 'Sunflower oil 1 L', barcodes: [{ barcode: '8801234500024' }] })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('custom suppliers', () => {
  it('a store admin adds one, audited', async () => {
    const res = await store()
      .post('/market/custom-suppliers')
      .send({ name: 'KB Halal', phone: '010-1234-5678' })
      .expect(201);
    supplierId = res.body.id;
    expect(res.body).toMatchObject({
      name: 'KB Halal',
      phone: '010-1234-5678',
      note: null,
      archived: false,
      autoStockIn: false,
      itemCount: 0,
      version: 1,
    });
    const audit = await auditFor(supplierId, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['custom_supplier.create']);
  });

  it('refuses a second working supplier with the same name', async () => {
    const res = await store()
      .post('/market/custom-suppliers')
      .send({ name: 'kb halal' })
      .expect(409);
    expect(res.body.error.code).toBe('NAME_TAKEN');
    await store().post('/market/custom-suppliers').send({ name: ' ' }).expect(400);
  });

  it('items are the store’s own products, box with the case quantity by default', async () => {
    const rice = await store()
      .post(`/market/custom-suppliers/${supplierId}/items`)
      .send({ productId: riceId, price: 52_000 })
      .expect(201);
    expect(rice.body).toMatchObject({
      productId: riceId,
      name: 'Basmati rice 5 kg',
      barcode: '8801234500017',
      unit: 'box',
      unitsPerBox: 4,
      price: 52_000,
      imageKey: null,
      archived: false,
    });
    // By the piece is always one, and the price is optional.
    const oil = await store()
      .post(`/market/custom-suppliers/${supplierId}/items`)
      .send({ productId: oilId, unit: 'piece', unitsPerBox: 12 })
      .expect(201);
    expect(oil.body).toMatchObject({ unit: 'piece', unitsPerBox: 1, price: null });
    // An item is listed once.
    const again = await store()
      .post(`/market/custom-suppliers/${supplierId}/items`)
      .send({ productId: riceId })
      .expect(409);
    expect(again.body.error.code).toBe('ITEM_LISTED');
  });

  it('takes the store’s own photo of the supplier’s product', async () => {
    const sharp = (await import('sharp')).default;
    const photo = await sharp({
      create: { width: 640, height: 800, channels: 3, background: '#3f7f6b' },
    })
      .png()
      .toBuffer();
    const img = await store()
      .post('/market/product-images')
      .attach('file', photo, 'rice.png')
      .expect(201);
    const detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    const rice = detail.body.items.find((i: { productId: string }) => i.productId === riceId);
    const res = await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${rice.id}`)
      .set('If-Match', String(rice.version))
      .send({ imageKey: img.body.imageKey, unitsPerBox: 6 })
      .expect(200);
    expect(res.body).toMatchObject({ imageKey: img.body.imageKey, unitsPerBox: 6 });
    expect(res.body.imageUrl).toEqual(expect.any(String));
    // Issue 165: lists show the small copy, written beside the original when it was stored.
    const small = img.body.imageKey.replace('.product.', '.thumb.').replace(/\.png$/, '.webp');
    expect(res.body.thumbnailUrl).toContain(small);
    expect(await loadProductImageKeys()).toContain(img.body.imageKey);
    // A key that is not this store's upload is refused.
    await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${rice.id}`)
      .set('If-Match', String(res.body.version))
      .send({ imageKey: `${otherId}.product.00000000-0000-4000-8000-000000000000.png` })
      .expect(400);
  });

  it('lists the supplier with its items; archiving takes an item off', async () => {
    let detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    expect(detail.body.items).toHaveLength(2);
    expect(detail.body.itemCount).toBe(2);
    const oil = detail.body.items.find((i: { productId: string }) => i.productId === oilId);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${oil.id}`)
      .set('If-Match', String(oil.version))
      .send({ archived: true })
      .expect(200);
    detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    expect(detail.body.itemCount).toBe(1);
    const list = await store().get('/market/custom-suppliers').expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: supplierId, name: 'KB Halal', itemCount: 1 }),
    ]);
    const audit = await auditFor(oil.id, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual([
      'custom_supplier_item.add',
      'custom_supplier_item.archive',
    ]);
  });

  it('edits and archives the supplier with the version', async () => {
    await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .send({ note: 'Pick up at the back door' })
      .expect(428);
    const edited = await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', '1')
      .send({ note: 'Pick up at the back door' })
      .expect(200);
    expect(edited.body).toMatchObject({ note: 'Pick up at the back door', version: 2 });
    await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', '1')
      .send({ archived: true })
      .expect(409);
    const archived = await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', '2')
      .send({ archived: true })
      .expect(200);
    expect(archived.body.archived).toBe(true);
    const add = await store()
      .post(`/market/custom-suppliers/${supplierId}/items`)
      .send({ productId: oilId })
      .expect(409);
    expect(add.body.error.code).toBe('SUPPLIER_ARCHIVED');
    // The name is free again once archived.
    await store().post('/market/custom-suppliers').send({ name: 'KB Halal' }).expect(201);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', '3')
      .send({ archived: false })
      .expect(409);
  });

  it('keeps an Auto Stock In switch, off at first; only admins change it, audited (#53)', async () => {
    const made = await store()
      .post('/market/custom-suppliers')
      .send({ name: 'Seoul Spices' })
      .expect(201);
    const id = made.body.id as string;
    expect(made.body.autoStockIn).toBe(false);
    await api
      .as(worker, storeId)
      .patch(`/market/custom-suppliers/${id}`)
      .set('If-Match', '1')
      .send({ autoStockIn: true })
      .expect(403);
    await api
      .as(otherAdmin, otherId)
      .patch(`/market/custom-suppliers/${id}`)
      .set('If-Match', '1')
      .send({ autoStockIn: true })
      .expect(404);
    await store()
      .patch(`/market/custom-suppliers/${id}`)
      .set('If-Match', '1')
      .send({ autoStockIn: 'yes' })
      .expect(400);
    const on = await store()
      .patch(`/market/custom-suppliers/${id}`)
      .set('If-Match', '1')
      .send({ autoStockIn: true })
      .expect(200);
    expect(on.body).toMatchObject({ autoStockIn: true, version: 2 });
    const list = await store().get('/market/custom-suppliers').expect(200);
    const rows = list.body.items as { id: string; autoStockIn: boolean }[];
    expect(rows.find((s) => s.id === id)?.autoStockIn).toBe(true);
    // Turning one on changes no other supplier.
    expect(rows.filter((s) => s.id !== id).every((s) => !s.autoStockIn)).toBe(true);
    const audit = await auditFor(id, { organizationId: storeId, userId: admin.userId });
    expect(audit.find((a) => a.action === 'custom_supplier.update')).toMatchObject({
      before: { autoStockIn: false },
      after: { autoStockIn: true },
    });
  });
});

describe('a logo for a Manual supplier (decided 2026-12-26)', () => {
  let id: string;
  const url = () => `/market/custom-suppliers/${id}/logo`;
  const inList = async () =>
    (await store().get('/market/custom-suppliers').expect(200)).body.items.find(
      (s: { id: string }) => s.id === id,
    );

  it('is uploaded by a store admin, shows in the list and on the page, audited', async () => {
    id = (await store().post('/market/custom-suppliers').send({ name: 'Halal Baraka' }).expect(201))
      .body.id;
    expect(await inList()).toMatchObject({ logoUrl: null, version: 1 });
    const set = await store().post(url()).attach('file', PNG, 'logo.png').expect(200);
    expect(set.body).toMatchObject({ id, logoUrl: expect.any(String), version: 2 });
    expect((await inList()).logoUrl).toEqual(expect.any(String));
    const page = await store().get(`/market/custom-suppliers/${id}`).expect(200);
    expect(page.body.logoUrl).toEqual(expect.any(String));
    // Editing the name keeps the logo, with the version the upload returned.
    const edited = await store()
      .patch(`/market/custom-suppliers/${id}`)
      .set('If-Match', '2')
      .send({ phone: '010-0000-0000' })
      .expect(200);
    expect(edited.body.logoUrl).toEqual(expect.any(String));
    const rows = await auditFor(id, { organizationId: storeId, userId: admin.userId });
    expect(rows.find((r) => r.action === 'custom_supplier.logo')).toMatchObject({
      actorId: admin.userId,
      before: { logo: false },
      after: { logo: true },
    });
    // Links to pictures are short-lived, so they are never written to the audit log.
    expect(JSON.stringify(rows)).not.toContain('logoUrl');
  });

  it('refuses a file that is not a picture, a missing file and one over 5 MB', async () => {
    const bad = await store()
      .post(url())
      .attach('file', Buffer.from('not a picture at all'), 'logo.png')
      .expect(400);
    expect(bad.body.error.fields.file).toBeDefined();
    await store().post(url()).expect(400);
    await store()
      .post(url())
      .attach('file', Buffer.alloc(5 * 1024 * 1024 + 1), 'big.png')
      .expect(413);
    await store()
      .post('/market/custom-suppliers/nope/logo')
      .attach('file', PNG, 'l.png')
      .expect(400);
  });

  it('is not for staff, and another store cannot reach it', async () => {
    await api.as(worker, storeId).post(url()).attach('file', PNG, 'l.png').expect(403);
    await api.as(worker, storeId).delete(url()).expect(403);
    await api.as(otherAdmin, otherId).post(url()).attach('file', PNG, 'l.png').expect(404);
    await api.as(otherAdmin, otherId).delete(url()).expect(404);
    expect((await inList()).logoUrl).toEqual(expect.any(String));
  });

  it('is taken off again', async () => {
    const off = await store().delete(url()).expect(200);
    expect(off.body.logoUrl).toBeNull();
    expect((await inList()).logoUrl).toBeNull();
  });
});

describe('moving over to the supplier’s real ManOrg account', () => {
  let movingId: string;
  const merge = (version: string) =>
    store()
      .post(`/market/custom-suppliers/${movingId}/merge`)
      .set('If-Match', version)
      .send({ organizationId: distId });

  it('needs the store to be connected with that account first', async () => {
    movingId = (
      await store().post('/market/custom-suppliers').send({ name: 'Cash and carry' }).expect(201)
    ).body.id;
    await store()
      .post(`/market/custom-suppliers/${movingId}/merge`)
      .send({ organizationId: distId })
      .expect(428);
    const res = await merge('1').expect(422);
    expect(res.body.error.code).toBe('NOT_CONNECTED');
    await api
      .as(worker, storeId)
      .post(`/market/custom-suppliers/${movingId}/merge`)
      .set('If-Match', '1')
      .send({ organizationId: distId })
      .expect(403);
    await api
      .as(otherAdmin, otherId)
      .post(`/market/custom-suppliers/${movingId}/merge`)
      .set('If-Match', '1')
      .send({ organizationId: distId })
      .expect(404);
  });

  it('archives the supplier and points it at the real account, audited', async () => {
    // The store asks to connect with the distributor (still waiting for approval is enough).
    const join = await api.as(distAdmin, distId).post('/market/join-link').expect(201);
    const u = new URL(join.body.link.path, 'http://x');
    await store()
      .post(`/market/join/${u.searchParams.get('to')}/${u.searchParams.get('key')}`)
      .expect(201);
    const res = await merge('1').expect(200);
    expect(res.body).toMatchObject({
      archived: true,
      mergedInto: { id: distId, name: 'Wholesale' },
      version: 2,
    });
    const list = await store().get('/market/custom-suppliers').expect(200);
    expect(list.body.items.find((s: { id: string }) => s.id === movingId).mergedInto).toEqual({
      id: distId,
      name: 'Wholesale',
    });
    const again = await merge('2').expect(409);
    expect(again.body.error.code).toBe('ALREADY_MERGED');
    const audit = await auditFor(movingId, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['custom_supplier.create', 'custom_supplier.merge']);
  });

  it('bringing the supplier back undoes the move', async () => {
    const res = await store()
      .patch(`/market/custom-suppliers/${movingId}`)
      .set('If-Match', '2')
      .send({ archived: false })
      .expect(200);
    expect(res.body).toMatchObject({ archived: false, mergedInto: null, version: 3 });
    const detail = await store().get(`/market/custom-suppliers/${movingId}`).expect(200);
    expect(detail.body.mergedInto).toBeNull();
  });
});

describe('custom suppliers stay private', () => {
  it('another store sees none of them and cannot use their ids', async () => {
    const other = api.as(otherAdmin, otherId);
    const list = await other.get('/market/custom-suppliers').expect(200);
    expect(list.body.items).toEqual([]);
    await other.get(`/market/custom-suppliers/${supplierId}`).expect(404);
    await other
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', '1')
      .send({ name: 'Mine now' })
      .expect(404);
    await other
      .post(`/market/custom-suppliers/${supplierId}/items`)
      .send({ productId: riceId })
      .expect(404);
  });

  it('cannot list another store’s product', async () => {
    const mine = await api
      .as(otherAdmin, otherId)
      .post('/market/custom-suppliers')
      .send({ name: 'Corner wholesaler' })
      .expect(201);
    await api
      .as(otherAdmin, otherId)
      .post(`/market/custom-suppliers/${mine.body.id}/items`)
      .send({ productId: riceId })
      .expect(404);
  });

  it('never shows in the distributor directory', async () => {
    const dir = await store().get('/market/directory?limit=50&q=KB').expect(200);
    expect(dir.body.items).toEqual([]);
  });

  it('staff and distributors are refused', async () => {
    await api.as(worker, storeId).get('/market/custom-suppliers').expect(403);
    await api
      .as(worker, storeId)
      .post('/market/custom-suppliers')
      .send({ name: 'Mine' })
      .expect(403);
    await api.as(distAdmin, distId).get('/market/custom-suppliers').expect(403);
  });
});
