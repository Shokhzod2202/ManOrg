/**
 * Decided 2026-12-08 (owner): a distributor's product can have a picture, an expiry date and a
 * sale. While a sale is in force every buyer pays the lower of its usual price and the sale price,
 * in the catalog, on orders and on deliveries. Ending a sale keeps its row; every step is audited.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, PNG, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let distAdmin: Session;
let storeAdmin: Session;
let otherAdmin: Session;
let distId: string;
let storeId: string;
let otherId: string;
let canId: string;
let vipId: string;

const dist = () => api.as(distAdmin, distId);
const store = () => api.as(storeAdmin, storeId);
const today = () => localDate('Asia/Seoul');

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  distAdmin = await api.register('Dist Admin');
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Dist');
  distId = await api.createOrganization(distAdmin, 'Istanbul Foods', 'distributor');
  storeId = await api.createOrganization(storeAdmin, 'Itaewon Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Wholesale', 'distributor');
  const vip = await dist()
    .post('/market/price-tiers')
    .send({ name: 'VIP', discountPercent: 10 })
    .expect(201);
  vipId = vip.body.id;
  const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
  await dist().post(`/applications/${applied.body.id}/approve`).expect(200);
  await dist().put(`/market/customers/${applied.body.id}/tier`).send({ tierId: vipId }).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('picture and expiry date', () => {
  it('creates a product with a picture and an expiry date, and shows a link to the picture', async () => {
    const image = await dist()
      .post('/market/product-images')
      .attach('file', PNG, 'can.png')
      .expect(201);
    const res = await dist()
      .post('/market/products')
      .send({
        name: 'Fire of Istanbul Gazoz',
        productCode: '10049',
        packQuantity: 330,
        packUnit: 'mL',
        anchorPrice: 850,
        expiryDate: '2027-01-15',
        imageKey: image.body.imageKey,
      })
      .expect(201);
    canId = res.body.id;
    expect(res.body).toMatchObject({
      expiryDate: '2027-01-15',
      imageKey: image.body.imageKey,
      sale: null,
    });
    expect(res.body.imageUrl).toEqual(expect.any(String));
  });

  it("refuses another organization's picture", async () => {
    const theirs = await api
      .as(otherAdmin, otherId)
      .post('/market/product-images')
      .attach('file', PNG, 'x.png')
      .expect(201);
    await dist()
      .post('/market/products')
      .send({ name: 'Borrowed picture', imageKey: theirs.body.imageKey })
      .expect(400);
  });

  it('removes the picture and changes the expiry date with the row version', async () => {
    const before = await dist().get(`/market/products/${canId}`).expect(200);
    const res = await dist()
      .patch(`/market/products/${canId}`)
      .set('If-Match', String(before.body.version))
      .send({ imageKey: null, expiryDate: '2027-02-01' })
      .expect(200);
    expect(res.body).toMatchObject({ imageKey: null, imageUrl: null, expiryDate: '2027-02-01' });
  });
});

describe('sale', () => {
  it('needs a sale price below the price, and a last day that is not past', async () => {
    await dist().put(`/market/products/${canId}/sale`).send({ salePrice: 850 }).expect(400);
    await dist()
      .put(`/market/products/${canId}/sale`)
      .send({ salePrice: 450, until: addDays(today(), -1) })
      .expect(400);
    const unpriced = await dist().post('/market/products').send({ name: 'No price' }).expect(201);
    await dist()
      .put(`/market/products/${unpriced.body.id}/sale`)
      .send({ salePrice: 100 })
      .expect(400);
  });

  it('a store cannot put a product on sale', async () => {
    await store().put(`/market/products/${canId}/sale`).send({ salePrice: 450 }).expect(404);
  });

  it('puts the product on sale until a day, audited', async () => {
    const until = addDays(today(), 30);
    const res = await dist()
      .put(`/market/products/${canId}/sale`)
      .send({ salePrice: 450, until })
      .expect(200);
    expect(res.body.sale).toEqual({ salePrice: 450, until });
    const audit = await auditFor(canId, { organizationId: distId, userId: distAdmin.userId });
    expect(audit.find((a) => a.action === 'product.sale')).toMatchObject({
      after: { salePrice: 450, until, price: 850 },
    });
  });

  it('the store sees the sale price beside its usual price', async () => {
    const cat = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(cat.body.items.find((p: { id: string }) => p.id === canId)).toMatchObject({
      anchorPrice: 850,
      regularPrice: 765,
      yourPrice: 450,
      sale: { salePrice: 450 },
      expiryDate: '2027-02-01',
    });
  });

  it('orders and deliveries use the sale price', async () => {
    const date = addDays(today(), 2);
    await store()
      .post('/orders')
      .send({ providerId: distId, deliveryDate: date, lines: [{ productId: canId, quantity: 24 }] })
      .expect(201);
    const listed = await dist().get(`/orders?from=${date}&to=${date}`).expect(200);
    expect(listed.body.items[0].value).toMatchObject({ kind: 'estimate', amount: 24 * 450 });
    const saved = await dist()
      .put(`/deliveries/${storeId}/${date}`)
      .send({ lines: [{ productId: canId, deliveredQuantity: 24 }] })
      .expect(200);
    const done = await dist().post(`/deliveries/${saved.body.id}/complete`).expect(200);
    expect(done.body.lines[0]).toMatchObject({ unitPrice: 450, lineValue: 24 * 450 });
  });

  it('a sale never raises a price: a lower tier price wins', async () => {
    await dist()
      .put(`/market/products/${canId}/tier-prices/${vipId}`)
      .send({ unitPrice: 400 })
      .expect(200);
    const cat = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(cat.body.items.find((p: { id: string }) => p.id === canId)).toMatchObject({
      regularPrice: 400,
      yourPrice: 400,
    });
    await dist()
      .put(`/market/products/${canId}/tier-prices/${vipId}`)
      .send({ unitPrice: null })
      .expect(200);
  });

  it('ending the sale brings the usual price back, keeps the delivered price, and is audited', async () => {
    const ended = await dist().post(`/market/products/${canId}/sale/end`).expect(200);
    expect(ended.body.sale).toBeNull();
    await dist().post(`/market/products/${canId}/sale/end`).expect(409);
    const cat = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    expect(cat.body.items.find((p: { id: string }) => p.id === canId)).toMatchObject({
      yourPrice: 765,
      sale: null,
    });
    const from = addDays(today(), -1);
    const to = addDays(today(), 3);
    const fin = await dist()
      .get(`/finance/deliveries?contractor_id=${storeId}&from=${from}&to=${to}`)
      .expect(200);
    expect(fin.body.items[0].lines[0]).toMatchObject({ unitPrice: 450 });
    const audit = await auditFor(canId, { organizationId: distId, userId: distAdmin.userId });
    expect(audit.map((a) => a.action)).toContain('product.sale.end');
  });

  it('a sale with no last day runs until it is ended', async () => {
    const res = await dist()
      .put(`/market/products/${canId}/sale`)
      .send({ salePrice: 500 })
      .expect(200);
    expect(res.body.sale).toEqual({ salePrice: 500, until: null });
  });
});

describe('one barcode and more pictures (decided 2026-12-10)', () => {
  it('sets the one barcode from the edit form, replacing the others, and refuses a taken one', async () => {
    const p = (
      await dist()
        .post('/market/products')
        .send({
          name: 'Two codes',
          barcodes: [{ barcode: '8800000000011' }, { barcode: '8800000000028', unitsPerScan: 6 }],
        })
        .expect(201)
    ).body;
    const other = (
      await dist()
        .post('/market/products')
        .send({ name: 'Other code', barcodes: [{ barcode: '8800000000035' }] })
        .expect(201)
    ).body;
    let res = await dist()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${p.version}"`)
      .send({ barcode: '8800000000042' })
      .expect(200);
    expect(res.body.barcodes.map((b: { barcode: string }) => b.barcode)).toEqual(['8800000000042']);
    await dist()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${res.body.version}"`)
      .send({ barcode: other.barcodes[0].barcode })
      .expect(409);
    await dist()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${res.body.version}"`)
      .send({ barcode: 'no' })
      .expect(400);
    res = await dist()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${res.body.version}"`)
      .send({ barcode: null })
      .expect(200);
    expect(res.body.barcodes).toEqual([]);
    const audit = await auditFor(p.id, { organizationId: distId, userId: distAdmin.userId });
    expect(audit.filter((a) => a.action === 'product.update').length).toBeGreaterThanOrEqual(2);
    await store()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${res.body.version}"`)
      .send({ barcode: '8800000000059' })
      .expect(404);
  });

  it('keeps more pictures in order; stores see them; only own pictures', async () => {
    const up = async () =>
      (await dist().post('/market/product-images').attach('file', PNG, 'p.png').expect(201)).body
        .imageKey as string;
    const [a, b, c] = [await up(), await up(), await up()];
    const p = (
      await dist()
        .post('/market/products')
        .send({ name: 'Many pictures', imageKey: a, moreImageKeys: [b, c], anchorPrice: 900 })
        .expect(201)
    ).body;
    expect(p.moreImageKeys).toEqual([b, c]);
    expect(p.moreImageUrls).toHaveLength(2);
    const cat = await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
    const seen = cat.body.items.find((i: { id: string }) => i.id === p.id);
    expect(seen.moreImageUrls).toHaveLength(2);
    const theirs = (
      await api.as(otherAdmin, otherId).post('/market/product-images').attach('file', PNG, 'x.png')
    ).body.imageKey;
    await dist()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${p.version}"`)
      .send({ moreImageKeys: [theirs] })
      .expect(400);
    await dist()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${p.version}"`)
      .send({ moreImageKeys: Array(8).fill(b) })
      .expect(400);
    const res = await dist()
      .patch(`/market/products/${p.id}`)
      .set('If-Match', `"${p.version}"`)
      .send({ moreImageKeys: [c] })
      .expect(200);
    expect(res.body.moreImageKeys).toEqual([c]);
  });
});
