/**
 * Decided 2026-12-17 (owner): in the store app, as in HayPay (2026-12-12), a shop barcode is found
 * under its other written forms. A US can of olives carries UPC-A 053800325002 (12 digits, as on
 * the POS); the phone reads it as EAN-13 0053800325002. Both are the same item.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let storeAdmin: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
const store = () => api.as(storeAdmin, storeId);
const UPC = '053800325002';
const AS_READ = '0053800325002';

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(storeAdmin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('a UPC-A item scanned as EAN-13 in the store app', () => {
  let olives: string;

  it('Scan finds the item saved with the 12-digit code, and the other way round', async () => {
    olives = (
      await store()
        .post('/market/products')
        .send({ name: 'Lindsay Olives', barcodes: [{ barcode: UPC }] })
        .expect(201)
    ).body.id;
    const hit = await store().get(`/market/barcodes/${AS_READ}`).expect(200);
    expect(hit.body).toMatchObject({ unitsPerScan: 1, product: { id: olives }, scale: null });
    expect((await store().get(`/market/barcodes/${UPC}`).expect(200)).body.product.id).toBe(olives);

    const kept = (
      await store()
        .post('/market/products')
        .send({ name: 'Saved as read', barcodes: [{ barcode: '0036000291452' }] })
        .expect(201)
    ).body.id;
    const back = await store().get('/market/barcodes/036000291452').expect(200);
    expect(back.body.product.id).toBe(kept);
  });

  it('the form as read wins when both forms are saved', async () => {
    const twelve = (
      await store()
        .post('/market/products')
        .send({ name: 'Twelve', barcodes: [{ barcode: '012345678905' }] })
        .expect(201)
    ).body.id;
    const thirteen = (
      await store()
        .post('/market/products')
        .send({ name: 'Thirteen', barcodes: [{ barcode: '0012345678905' }] })
        .expect(201)
    ).body.id;
    expect((await store().get('/market/barcodes/012345678905').expect(200)).body.product.id).toBe(
      twelve,
    );
    expect((await store().get('/market/barcodes/0012345678905').expect(200)).body.product.id).toBe(
      thirteen,
    );
  });

  it('Stock search and a stock-out by barcode find it too', async () => {
    const rows = (await store().get(`/market/stock?q=${AS_READ}`).expect(200)).body.items;
    expect(rows.map((r: { productId: string }) => r.productId)).toEqual([olives]);
    const out = await store()
      .post('/market/stock/out')
      .send({ kind: 'waste', reason: 'dented can', lines: [{ barcode: AS_READ, quantity: 1 }] });
    expect(JSON.stringify(out.body)).not.toContain('No product with barcode');
  });

  it('own codes still match exactly; another store’s item is never found', async () => {
    await store()
      .post('/market/products')
      .send({ name: 'Own code', barcodes: [{ barcode: '0007' }] })
      .expect(201);
    await store().get('/market/barcodes/007').expect(404);
    await store().get('/market/barcodes/00007').expect(404);
    await api.as(otherAdmin, otherId).get(`/market/barcodes/${AS_READ}`).expect(404);
    await store().get('/market/barcodes/0000053800325').expect(404);
  });
});
