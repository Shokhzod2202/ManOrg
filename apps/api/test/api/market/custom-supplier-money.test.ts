/**
 * Decided 2026-12-29 (owner, issue 167): a store logs what it pays its Manual suppliers and sees
 * what it owes: the starting balance plus what was taken into stock minus the payments.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let manager: Session & { membershipId: string };
let otherAdmin: Session;
let storeId: string;
let otherId: string;
let supplierId: string;
let rice: string;
let oil: string;
let tea: string;
let paymentId: string;
const store = () => api.as(admin, storeId);
const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const base = () => `/market/custom-suppliers/${supplierId}`;

async function item(name: string, body: object) {
  const p = await store().post('/market/products').send({ name }).expect(201);
  const r = await store()
    .post(`${base()}/items`)
    .send({ productId: p.body.id, ...body })
    .expect(201);
  return r.body.id as string;
}
async function order(lines: { itemId: string; quantity: number }[]) {
  const r = await store()
    .post(`${base()}/orders`)
    .send({ pickupOn: day(1), lines })
    .expect(201);
  return r.body as { id: string; version: number; owed: number | null; lines: { id: string }[] };
}
const receive = (o: { id: string; version: number }, lines: object[] = []) =>
  store()
    .post(`/market/custom-supplier-orders/${o.id}/receive`)
    .set('If-Match', String(o.version))
    .send({ lines });
const finance = async (q = '') => (await store().get(`${base()}/finance${q}`).expect(200)).body;
async function start(startedOn: string, openingBalance: number) {
  const { version } = await finance();
  return store()
    .put(`${base()}/finance/start`)
    .set('If-Match', String(version))
    .send({ startedOn, openingBalance });
}
const pay = (fields: Record<string, string>, as = store()) => {
  let r = as.post(`${base()}/payments`);
  for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  return r;
};
const owed = async () => (await finance()).owed as number | null;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  manager = await api.hireEmployee(storeId, admin, 'Store Manager');
  const members = await store().get('/members').expect(200);
  const m = members.body.items.find((x: { user: { id: string } }) => x.user.id === manager.userId);
  await store()
    .patch(`/members/${m.id}`)
    .set('If-Match', String(m.version))
    .send({ manager: true })
    .expect(200);
  supplierId = (
    await store().post('/market/custom-suppliers').send({ name: 'Global Service' }).expect(201)
  ).body.id;
  rice = await item('Rice', { unit: 'box', unitsPerBox: 4, price: 50_000 });
  oil = await item('Oil', { unit: 'piece', price: 4_500 });
  tea = await item('Tea', { unit: 'piece' });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('what the store owes a Manual supplier', () => {
  it('is not worked out until the store sets a starting balance', async () => {
    const o = await order([{ itemId: rice, quantity: 2 }]);
    expect(o.owed).toBeNull();
    const got = await receive(o).expect(200);
    expect(got.body.owed).toBe(100_000);
    // It came long ago, so it is before the day the store starts.
    await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.customSupplierOrder.update({
        where: { id: o.id },
        data: { receivedAt: new Date(Date.now() - 40 * 86_400_000) },
      }),
    );
    expect(await finance()).toMatchObject({
      startedOn: null,
      owed: null,
      received: 0,
      entries: [],
    });
    const list = await store().get('/market/custom-suppliers/balances').expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ supplierId, startedOn: null, owed: null }),
    ]);
    const early = await pay({ amount: '1000', paidOn: day(0) }).expect(422);
    expect(early.body.error.code).toBe('MONEY_NOT_STARTED');
  });

  it('starts from a day and what was owed then', async () => {
    const res = await start(day(-30), 200_000);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ startedOn: day(-30), openingBalance: 200_000, owed: 200_000 });
    const audit = await auditFor(supplierId, { organizationId: storeId, userId: admin.userId });
    expect(audit.find((a) => a.action === 'custom_supplier.money_start')).toMatchObject({
      before: { startedOn: null, openingBalance: 0 },
      after: { startedOn: day(-30), openingBalance: 200_000 },
    });
    // An earlier start takes the old order in; the store may change its mind.
    expect((await start(day(-60), 0)).body.owed).toBe(100_000);
    expect((await start(day(-30), 200_000)).body.owed).toBe(200_000);
  });

  it('refuses a day to come, fractions and a missing or old version', async () => {
    expect((await start(day(1), 0)).status).toBe(400);
    expect((await start(day(-30), 1.5)).status).toBe(400);
    const body = { startedOn: day(-30), openingBalance: 0 };
    await store().put(`${base()}/finance/start`).send(body).expect(428);
    await store().put(`${base()}/finance/start`).set('If-Match', '1').send(body).expect(409);
  });

  it('counts an order only once it is taken into stock, for the pieces that came', async () => {
    const o = await order([
      { itemId: rice, quantity: 2 },
      { itemId: oil, quantity: 10 },
      { itemId: tea, quantity: 3 },
    ]);
    expect(await owed()).toBe(200_000);
    // One box and three of the four pieces of the second came; no oil was missing.
    await receive(o, [{ id: o.lines[0]!.id, pieces: 7 }]).expect(200);
    const f = await finance();
    // 7 pieces of a 50,000 box of 4, and 10 oils at 4,500. Tea has no price.
    expect(f).toMatchObject({ received: 87_500 + 45_000, owed: 332_500, unpricedLines: 1 });
    expect(f.entries).toEqual([
      expect.objectContaining({ kind: 'order', id: o.id, date: day(0), amount: 132_500 }),
    ]);

    // Correcting the price keeps the pieces that came; correcting the quantity replaces them.
    const read = async () =>
      (await store().get(`/market/custom-supplier-orders/${o.id}`).expect(200)).body;
    const correct = async (line: object) =>
      store()
        .patch(`/market/custom-supplier-orders/${o.id}/invoice`)
        .set('If-Match', String((await read()).version))
        .send({ lines: [{ id: o.lines[0]!.id, ...line }] });
    expect((await correct({ quantity: 2, price: 40_000 })).status).toBe(200);
    expect((await read()).owed).toBe(70_000 + 45_000);
    expect((await correct({ quantity: 1 })).body.owed).toBe(40_000 + 45_000);
    expect(await owed()).toBe(285_000);
  });

  it('goes down by each payment, whatever the day it is logged', async () => {
    const res = await pay({
      amount: '100000',
      paidOn: day(-10),
      method: 'cash',
      note: 'At pickup',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      amount: 100_000,
      paidOn: day(-10),
      method: 'cash',
      note: 'At pickup',
      removed: false,
      proofUrl: null,
      version: 1,
    });
    paymentId = res.body.id;
    expect(await owed()).toBe(185_000);
    const recent = await finance(`?from=${day(-5)}&to=${day(0)}`);
    expect(recent).toMatchObject({ owed: 185_000, period: { received: 85_000, paid: 0 } });
    expect(recent.entries).toHaveLength(1);
    const list = await store().get('/market/custom-suppliers/balances').expect(200);
    expect(list.body.items[0].owed).toBe(185_000);
  });

  it('keeps a receipt, a picture or a PDF, also added later', async () => {
    const bad = await store()
      .post(`${base()}/payments/${paymentId}/proof`)
      .attach('proof', Buffer.from('not a picture'), 'receipt.png');
    expect(bad.status).toBe(400);
    const res = await store()
      .post(`${base()}/payments/${paymentId}/proof`)
      .attach('proof', PNG, 'receipt.png')
      .expect(200);
    expect(res.body.proofUrl).toContain('.payment.');
    await store().post(`${base()}/payments/${paymentId}/proof`).expect(400);
  });

  it('logs the same key once, also when sent twice at the same time', async () => {
    const send = (amount: string) =>
      pay({ amount, paidOn: day(-2) }).set('Idempotency-Key', 'invoice-2026-12-a');
    const [a, b] = await Promise.all([send('5000'), send('5000')]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).toBe(b.body.id);
    expect(await owed()).toBe(180_000);
    expect((await send('6000')).body.error.code).toBe('IDEMPOTENCY_KEY_USED');
    await pay({ amount: '1', paidOn: day(0) })
      .set('Idempotency-Key', 'short')
      .expect(400);
  });

  it('corrects, removes and restores a payment, and keeps what it was', async () => {
    const at = `${base()}/payments/${paymentId}`;
    const now = (await finance()).entries.find((e: { id: string }) => e.id === paymentId);
    await store().patch(at).send({ amount: 90_000 }).expect(428);
    await store().patch(at).set('If-Match', '1').send({ amount: 90_000 }).expect(409);
    const edited = await store()
      .patch(at)
      .set('If-Match', String(now.version))
      .send({ amount: 90_000, note: null })
      .expect(200);
    expect(edited.body).toMatchObject({ amount: 90_000, note: null, method: 'cash' });
    expect(await owed()).toBe(190_000);
    const gone = await store()
      .post(`${at}/remove`)
      .set('If-Match', String(edited.body.version))
      .expect(200);
    expect(gone.body.removed).toBe(true);
    expect(await owed()).toBe(280_000);
    expect((await finance()).entries).toContainEqual(
      expect.objectContaining({ id: paymentId, removed: true, counts: false }),
    );
    const v = String(gone.body.version);
    expect((await store().patch(at).set('If-Match', v).send({ amount: 1 })).body.error.code).toBe(
      'PAYMENT_REMOVED',
    );
    await store().post(`${at}/remove`).set('If-Match', v).expect(409);
    await store().post(`${at}/restore`).set('If-Match', v).expect(200);
    expect(await owed()).toBe(190_000);
    const audit = await auditFor(paymentId, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action).sort()).toEqual(
      ['log', 'proof', 'remove', 'restore', 'update'].map((a) => `custom_supplier_payment.${a}`),
    );
    expect(audit.find((a) => a.action.endsWith('.update'))).toMatchObject({
      before: { amount: 100_000, note: 'At pickup' },
      after: { amount: 90_000, note: null },
    });
  });

  it('refuses a wrong amount, a day to come or before the starting balance', async () => {
    for (const amount of ['0', '-5', '1.5', 'x']) await pay({ amount, paidOn: day(0) }).expect(400);
    await pay({ amount: '100', paidOn: day(1) }).expect(400);
    const early = await pay({ amount: '100', paidOn: day(-31) }).expect(400);
    expect(early.body.error.fields.paidOn[0]).toContain(day(-30));
    await pay({ amount: '100', paidOn: day(0), method: 'gold' }).expect(400);
    await pay({ amount: '100', paidOn: day(0), organizationId: otherId }).expect(400);
    await store().get(`${base()}/finance?from=yesterday`).expect(400);
  });

  it('is for admins of that store only, not its Manager', async () => {
    const at = `${base()}/payments/${paymentId}`;
    const tries = (as: ReturnType<Api['as']>) => [
      as.get(`${base()}/finance`),
      as
        .put(`${base()}/finance/start`)
        .set('If-Match', '1')
        .send({ startedOn: day(0), openingBalance: 0 }),
      pay({ amount: '100', paidOn: day(0) }, as),
      as.patch(at).set('If-Match', '1').send({ amount: 1 }),
      as.post(`${at}/proof`).attach('proof', PNG, 'r.png'),
      as.post(`${at}/remove`).set('If-Match', '1'),
      as.post(`${at}/restore`).set('If-Match', '1'),
    ];
    for (const r of tries(api.as(manager, storeId))) expect((await r).status).toBe(403);
    await api.as(manager, storeId).get('/market/custom-suppliers/balances').expect(403);
    for (const r of tries(api.as(otherAdmin, otherId))) expect((await r).status).toBe(404);
    const other = await api
      .as(otherAdmin, otherId)
      .get('/market/custom-suppliers/balances')
      .expect(200);
    expect(other.body.items).toEqual([]);
    // A Manager works with the supplier without seeing the money.
    const seen = await api.as(manager, storeId).get(base()).expect(200);
    expect(JSON.stringify(seen.body)).not.toMatch(/openingBalance|startedOn/);
    expect(await owed()).toBe(190_000);
  });
});
