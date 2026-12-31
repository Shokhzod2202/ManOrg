/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-pos-sales-file.md): a kiosk's sales file is looked
 * at before it is recorded: which product each item is, and which days are in already.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let other: Session;
let clerk: Session;
let storeId: string;
let otherId: string;
let cola: string;
let bread: string;
const store = () => api.as(admin, storeId);
const today = localDate('Asia/Seoul');
const [d1, d2] = [addDays(today, -1), addDays(today, -2)];
const check = (body: object, as = store()) => as.post('/market/sales/pos-check').send(body);
const record = (importKey: string, productId: string, soldAt: string) =>
  store()
    .post('/market/stock/out')
    .send({ kind: 'sale', importKey, lines: [{ productId, quantity: 2, unitPrice: 900, soldAt }] })
    .expect(200);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  other = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Clerk');
  const make = (body: object) =>
    store()
      .post('/market/products')
      .send(body)
      .expect(201)
      .then((r) => r.body.id as string);
  cola = await make({
    name: 'Cola 1.5 L',
    productCode: 'Cola-1',
    barcodes: [{ barcode: '036000291452' }, { barcode: 'BOX-1', unitsPerScan: 6 }],
  });
  bread = await make({ name: 'Go‘shtli non', barcodes: [{ barcode: '0007' }] });
  await make({ name: 'Rice' });
  await make({ name: 'rice' });
});
afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('which product an item is', () => {
  it('goes by barcode, then code, then the exact name, and never guesses', async () => {
    const { body } = await check({
      items: [
        { barcode: '0036000291452' },
        { barcode: 'BOX-1' },
        { barcode: '404', code: 'cola-1' },
        { barcode: '404', name: "go'shtli  non" },
        { name: 'Rice' },
        { name: 'Cola' },
      ],
      days: [],
    }).expect(200);
    expect(body.items).toEqual([
      { productId: cola, name: 'Cola 1.5 L', unitsPerScan: 1, by: 'barcode' },
      { productId: cola, name: 'Cola 1.5 L', unitsPerScan: 6, by: 'barcode' },
      { productId: cola, name: 'Cola 1.5 L', unitsPerScan: 1, by: 'code' },
      { productId: bread, name: 'Go‘shtli non', unitsPerScan: 1, by: 'name' },
      { productId: null, reason: 'several' },
      { productId: null, reason: 'unknown' },
    ]);
    expect(body).toMatchObject({ today, days: [] });
  });
  it('knows only this store’s products', async () => {
    const { body } = await check(
      { items: [{ barcode: '036000291452' }], days: [d1] },
      api.as(other, otherId),
    ).expect(200);
    expect(body.items).toEqual([{ productId: null, reason: 'unknown' }]);
  });
});

describe('which days are in', () => {
  const days = async () =>
    (await check({ items: [], days: [d1, d2, d1] }).expect(200)).body.days as object[];
  it('says what is in, what was recorded another way, and changes nothing', async () => {
    await record(`pos-${d2}`, cola, d2);
    await record(`pos-${d2}-2`, bread, `${d2} 14:00`);
    await record('another key', cola, d1);
    const [a, b] = await days();
    expect(a).toMatchObject({ day: d2, parts: 2, otherUnits: 0 });
    expect(new Set((a as { productIds: string[] }).productIds)).toEqual(new Set([cola, bread]));
    expect(b).toEqual({
      day: d1,
      parts: 0,
      productIds: [],
      importedAt: null,
      otherUnits: 2,
      appUnits: 0,
    });
    const before = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.stockMovement.count(),
    );
    await days();
    expect(
      await asOwner({ organizationId: storeId, userId: null }, (tx) => tx.stockMovement.count()),
    ).toBe(before);
  });
  it('is not another store’s', async () => {
    const { body } = await check({ items: [], days: [d2] }, api.as(other, otherId)).expect(200);
    expect(body.days[0]).toMatchObject({ parts: 0, productIds: [], otherUnits: 0 });
  });
});

describe('who may, and what', () => {
  it('is for people who may correct stock', async () => {
    const body = { items: [], days: [] };
    await check(body, api.as(clerk, storeId)).expect(403);
    await check(body, api.as(other, storeId)).expect(404);
  });
  it('refuses an item with nothing to go by, a wrong date and unknown fields', async () => {
    await check({ items: [{}], days: [] }).expect(400);
    await check({ items: [], days: ['2026-02-30'] }).expect(400);
    await check({ items: [], days: [], record: true }).expect(400);
    await check({ items: Array(2001).fill({ name: 'x' }), days: [] }).expect(400);
  });
});
