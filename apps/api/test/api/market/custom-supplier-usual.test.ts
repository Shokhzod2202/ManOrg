/**
 * Decided 2026-12-29 (owner, issue 167): starred items and the usual amounts of a Manual supplier.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let worker: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
let at: string;
const item: Record<string, string> = {};
const store = () => api.as(admin, storeId);
const day = (n: number) => addDays(localDate('Asia/Seoul'), n);

async function add(name: string, body: Record<string, unknown>) {
  const p = await store().post('/market/products').send({ name }).expect(201);
  const i = await store()
    .post(`${at}/items`)
    .send({ productId: p.body.id, ...body })
    .expect(201);
  item[name] = i.body.id;
}
/** Places an order, then moves it to the day it was picked up. */
async function order(pickedUp: string, lines: [string, number, string][]) {
  const o = await store()
    .post(`${at}/orders`)
    .send({
      pickupOn: day(1),
      lines: lines.map(([n, quantity, unit]) => ({ itemId: item[n], quantity, unit })),
    })
    .expect(201);
  await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
    tx.customSupplierOrder.update({
      where: { id: o.body.id },
      data: { pickupOn: new Date(`${pickedUp}T00:00:00Z`) },
    }),
  );
  return o.body as { id: string; version: number };
}
const usual = async (date = day(1)) =>
  (await store().get(`${at}/usual?date=${date}`).expect(200)).body;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  worker = await api.hireEmployee(storeId, admin, 'Cashier');
  const s = await store().post('/market/custom-suppliers').send({ name: 'KB Halal' }).expect(201);
  at = `/market/custom-suppliers/${s.body.id}`;
  await add('rice', { unit: 'box', unitsPerBox: 4 });
  await add('oil', { unit: 'box', unitsPerBox: 12, alsoByPiece: true });
  await add('tea', { unit: 'piece' });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('usual amounts from a Manual supplier', () => {
  it('guesses nothing from one order', async () => {
    await order(day(-3), [
      ['rice', 2, 'box'],
      ['oil', 1, 'box'],
      ['tea', 5, 'piece'],
    ]);
    expect(await usual()).toEqual({ date: day(1), basedOn: 1, sameWeekday: false, items: [] });
  });

  it('counts boxes and pieces together, and guesses in the unit an item is ordered in', async () => {
    await order(day(-4), [
      ['rice', 4, 'box'],
      ['oil', 6, 'piece'],
    ]);
    const cancelled = await order(day(-5), [['tea', 9, 'piece']]);
    await store()
      .patch(`/market/custom-supplier-orders/${cancelled.id}`)
      .set('If-Match', String(cancelled.version))
      .send({ cancelled: true })
      .expect(200);
    const r = await usual();
    expect(r.basedOn).toBe(2);
    const by = Object.fromEntries(r.items.map((i: { itemId: string }) => [i.itemId, i]));
    // 2 and 4 boxes: 3 boxes. 12 and 6 pieces: 9 pieces. The cancelled tea does not count.
    expect(by[item.rice!]).toEqual({ itemId: item.rice, unit: 'box', quantity: 3, times: 2 });
    expect(by[item.oil!]).toEqual({ itemId: item.oil, unit: 'piece', quantity: 9, times: 2 });
    expect(by[item.tea!]).toBeUndefined();
    expect((await usual(day(90))).items).toEqual([]);
  });

  it('leaves out an item taken off the list', async () => {
    const s = await store().get(at).expect(200);
    const oil = s.body.items.find((i: { id: string }) => i.id === item.oil);
    await store()
      .patch(`${at}/items/${item.oil}`)
      .set('If-Match', String(oil.version))
      .send({ archived: true })
      .expect(200);
    expect((await usual()).items.map((i: { itemId: string }) => i.itemId)).toEqual([item.rice]);
  });
});

describe('starred items', () => {
  it('stars and unstars without changing the version', async () => {
    const find = async () =>
      (await store().get(at).expect(200)).body.items.find(
        (i: { id: string }) => i.id === item.rice,
      );
    const before = await find();
    expect(before.starred).toBe(false);
    await store().put(`${at}/items/${item.rice}/star`).send({ starred: true }).expect(200);
    expect(await find()).toMatchObject({ starred: true, version: before.version });
    await store().put(`${at}/items/${item.rice}/star`).send({ starred: false }).expect(200);
    expect((await find()).starred).toBe(false);
    await store().put(`${at}/items/${item.rice}/star`).send({}).expect(400);
  });
});

it('is for the store that keeps the supplier', async () => {
  for (const [as, status] of [
    [api.as(worker, storeId), 403],
    [api.as(otherAdmin, otherId), 404],
  ] as const) {
    await as.get(`${at}/usual?date=${day(1)}`).expect(status);
    await as.put(`${at}/items/${item.rice}/star`).send({ starred: true }).expect(status);
  }
  await store().get(`${at}/usual`).expect(400);
});
