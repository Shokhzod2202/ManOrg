/**
 * Decided 2026-12-13 (owner): a store orders from its own custom suppliers like from a
 * distributor: quantities of the items on that supplier's list, a pickup day, and an invoice.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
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
let riceItem: string;
let oilItem: string;
let teaItem: string;
let orderId: string;
const store = () => api.as(admin, storeId);
const today = () => localDate('Asia/Seoul');
const tomorrow = () => addDays(today(), 1);

async function product(name: string, barcode: string, caseQuantity?: number) {
  const res = await store()
    .post('/market/products')
    .send({ name, barcodes: [{ barcode }], ...(caseQuantity ? { caseQuantity } : {}) })
    .expect(201);
  return res.body.id as string;
}

async function item(productId: string, body: Record<string, unknown> = {}) {
  const res = await store()
    .post(`/market/custom-suppliers/${supplierId}/items`)
    .send({ productId, ...body })
    .expect(201);
  return res.body.id as string;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  worker = await api.hireEmployee(storeId, admin, 'Cashier');
  supplierId = (
    await store().post('/market/custom-suppliers').send({ name: 'KB Halal' }).expect(201)
  ).body.id;
  riceItem = await item(await product('Basmati rice 5 kg', '8801234500017', 4), { price: 52_000 });
  oilItem = await item(await product('Sunflower oil 1 L', '8801234500024'), {
    unit: 'piece',
    price: 4_500,
  });
  teaItem = await item(await product('Black tea 450 g', '8801234500031'));
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('ordering from a custom supplier', () => {
  it('places an order numbered per supplier, with prices as they are now', async () => {
    const res = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({
        pickupOn: tomorrow(),
        note: 'Pick up after 10',
        lines: [
          { itemId: riceItem, quantity: 2 },
          { itemId: oilItem, quantity: 6 },
          { itemId: teaItem, quantity: 1 },
        ],
      })
      .expect(201);
    orderId = res.body.id;
    expect(res.body).toMatchObject({
      supplierId,
      supplierName: 'KB Halal',
      number: 1,
      pickupOn: tomorrow(),
      note: 'Pick up after 10',
      status: 'placed',
      lineCount: 3,
      total: 2 * 52_000 + 6 * 4_500,
      unpricedLines: 1,
      store: { name: 'Halal Mart' },
      version: 1,
    });
    expect(res.body.lines).toEqual([
      expect.objectContaining({
        itemId: riceItem,
        name: 'Basmati rice 5 kg',
        barcode: '8801234500017',
        unit: 'box',
        unitsPerBox: 4,
        quantity: 2,
        pieces: 8,
        price: 52_000,
        amount: 104_000,
      }),
      expect.objectContaining({ itemId: oilItem, unit: 'piece', pieces: 6, amount: 27_000 }),
      expect.objectContaining({ itemId: teaItem, price: null, amount: null }),
    ]);
    const audit = await auditFor(orderId, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['custom_supplier_order.place']);
  });

  it('keeps the invoice when the item’s price changes later', async () => {
    const detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    const rice = detail.body.items.find((i: { id: string }) => i.id === riceItem);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${riceItem}`)
      .set('If-Match', String(rice.version))
      .send({ price: 60_000 })
      .expect(200);
    const order = await store().get(`/market/custom-supplier-orders/${orderId}`).expect(200);
    expect(order.body.lines[0]).toMatchObject({ price: 52_000, amount: 104_000 });
  });

  it('numbers the next order 2 and lists the newest first', async () => {
    const next = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(201);
    expect(next.body).toMatchObject({ number: 2, total: 60_000, unpricedLines: 0 });
    const list = await store().get(`/market/custom-suppliers/${supplierId}/orders`).expect(200);
    expect(list.body.items.map((o: { number: number }) => o.number)).toEqual([2, 1]);
  });

  it('refuses a past pickup day, unknown items and the same item twice', async () => {
    const url = `/market/custom-suppliers/${supplierId}/orders`;
    await store()
      .post(url)
      .send({ pickupOn: addDays(today(), -1), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(400);
    await store()
      .post(url)
      .send({ pickupOn: today(), lines: [{ itemId: supplierId, quantity: 1 }] })
      .expect(400);
    await store()
      .post(url)
      .send({
        pickupOn: today(),
        lines: [
          { itemId: riceItem, quantity: 1 },
          { itemId: riceItem, quantity: 2 },
        ],
      })
      .expect(400);
    await store().post(url).send({ pickupOn: today(), lines: [] }).expect(400);
    await store()
      .post(url)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 0 }] })
      .expect(400);
  });

  it('changes a placed order with the version, then cancels it', async () => {
    const url = `/market/custom-supplier-orders/${orderId}`;
    await store().patch(url).send({ note: 'x' }).expect(428);
    const changed = await store()
      .patch(url)
      .set('If-Match', '1')
      .send({ pickupOn: addDays(today(), 2), lines: [{ itemId: teaItem, quantity: 3 }] })
      .expect(200);
    expect(changed.body).toMatchObject({
      pickupOn: addDays(today(), 2),
      lineCount: 1,
      total: 0,
      unpricedLines: 1,
      version: 2,
    });
    await store().patch(url).set('If-Match', '1').send({ note: 'late' }).expect(409);
    const cancelled = await store()
      .patch(url)
      .set('If-Match', '2')
      .send({ cancelled: true })
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    const closed = await store()
      .patch(url)
      .set('If-Match', '3')
      .send({ note: 'again' })
      .expect(409);
    expect(closed.body.error.code).toBe('ORDER_CLOSED');
    const audit = await auditFor(orderId, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual([
      'custom_supplier_order.place',
      'custom_supplier_order.update',
      'custom_supplier_order.cancel',
    ]);
  });

  it('does not order an item taken off the list or from an archived supplier', async () => {
    const detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    const tea = detail.body.items.find((i: { id: string }) => i.id === teaItem);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${teaItem}`)
      .set('If-Match', String(tea.version))
      .send({ archived: true })
      .expect(200);
    await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: teaItem, quantity: 1 }] })
      .expect(400);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', String(detail.body.version))
      .send({ archived: true })
      .expect(200);
    const res = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(409);
    expect(res.body.error.code).toBe('SUPPLIER_ARCHIVED');
  });
});

describe('custom supplier orders stay private', () => {
  it('another store cannot see or change them', async () => {
    const other = api.as(otherAdmin, otherId);
    await other.get(`/market/custom-suppliers/${supplierId}/orders`).expect(404);
    await other.get(`/market/custom-supplier-orders/${orderId}`).expect(404);
    await other
      .patch(`/market/custom-supplier-orders/${orderId}`)
      .set('If-Match', '1')
      .send({ note: 'mine' })
      .expect(404);
    await other
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(404);
  });

  it('staff are refused', async () => {
    await api.as(worker, storeId).get(`/market/custom-supplier-orders/${orderId}`).expect(403);
    await api.as(worker, storeId).get(`/market/custom-suppliers/${supplierId}/orders`).expect(403);
  });
});
