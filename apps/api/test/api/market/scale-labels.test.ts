/**
 * Decided 2026-12-09 (owner): weighed items carry a CAS scale label whose barcode starts with 2:
 * the first 7 digits are the item's scale code, the next 5 the price of that pack.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseScaleBarcode, validEan13 } from '../../../src/market/scale-barcode';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let storeAdmin: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
const store = () => api.as(storeAdmin, storeId);
const LABEL = '2000070119006'; // Beef leg boneless, 2,060 g at 578 won per 100 g = 11,900 won

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(storeAdmin, 'Butcher', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('reading a scale label', () => {
  it('splits it into the scale code and the pack price, and checks the check digit', () => {
    expect(parseScaleBarcode(LABEL)).toEqual({ itemCode: '2000070', price: 11900 });
    expect(parseScaleBarcode('2000070119007')).toBeNull();
    expect(parseScaleBarcode('8801234567893')).toBeNull();
    expect(validEan13('8801234567893')).toBe(true);
  });
});

describe('scale labels in the store', () => {
  let beef: string;

  it('a label finds the item saved with its scale code, as one pack at the printed price', async () => {
    beef = (
      await store()
        .post('/market/products')
        .send({ name: 'Beef leg boneless', anchorPrice: 10000, barcodes: [{ barcode: '2000070' }] })
        .expect(201)
    ).body.id;
    const hit = await store().get(`/market/barcodes/${LABEL}`).expect(200);
    expect(hit.body).toMatchObject({
      unitsPerScan: 1,
      product: { id: beef },
      scale: { itemCode: '2000070', price: 11900 },
    });
    // An ordinary barcode has no scale part.
    const plain = await store().get('/market/barcodes/2000070').expect(200);
    expect(plain.body.scale).toBeNull();
    // Stock search finds it by the label too.
    const rows = (await store().get(`/market/stock?q=${LABEL}`).expect(200)).body.items;
    expect(rows.map((r: { productId: string }) => r.productId)).toEqual([beef]);
  });

  it('an unknown scale code is not found; another store’s item is never found', async () => {
    await store().get('/market/barcodes/2000099119001').expect(404);
    await api.as(otherAdmin, otherId).get(`/market/barcodes/${LABEL}`).expect(404);
  });

  it('a sale from a label counts the printed price in the sales report, not the shelf price', async () => {
    await store()
      .post('/market/stock/receive')
      .send({ lines: [{ productId: beef, quantity: 3 }] })
      .expect(200);
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: beef, quantity: 1, unitPrice: 11900 }] })
      .expect(200);
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: beef, quantity: 1 }] })
      .expect(200);
    const res = await store().get('/market/sales/report?period=today').expect(200);
    expect(res.body).toMatchObject({ total: 11900 + 10000, units: 2 });
  });

  it('a negative price is refused', async () => {
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: beef, quantity: 1, unitPrice: -1 }] })
      .expect(400);
  });
});
