/**
 * Decided 2026-12-30 (roadmap, Pay later): a known client takes the items now and sends the transfer
 * by a date. Off until the store turns it on; one unpaid purchase at a time, up to the store's limit.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PayLaterService } from '../../src/checkout/pay-later.service';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp, PNG, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let other: Session;
let storeId: string;
let otherId: string;
let client: Session;
let client2: Session;
let cola: string;

const adm = () => api.as(owner, storeId);
const cl = (s: Session = client) => api.as(s);
const today = () => localDate('Asia/Seoul');
const SETTINGS = {
  bankName: 'KB국민은행',
  accountNumber: '123456-01-234567',
  accountHolder: 'Halal Mart',
  autoApproveTransfers: false,
  scanAnywhere: true,
};

async function signUp(name: string, phone: string): Promise<Session> {
  const email = `${name.toLowerCase()}.later@client.test`;
  const r = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name, email, password: 'Password123!', phone })
    .expect(201);
  return {
    userId: r.body.user.id,
    email,
    name,
    accessToken: r.body.tokens.accessToken,
    refreshToken: r.body.tokens.refreshToken,
  };
}
/** Puts this many colas (2,000 won each) in the basket. */
async function fill(quantity: number, s = client) {
  const lines = `/client/stores/${storeId}/basket/lines`;
  const r = await cl(s).post(lines).send({ code: '8801234567893' }).expect(201);
  const line = r.body.basket.lines[0] as { id: string };
  await cl(s).patch(`${lines}/${line.id}`).send({ quantity }).expect(200);
}
const payLater = (s = client) =>
  cl(s).post(`/client/stores/${storeId}/basket/pay`).send({ payLater: true });
const send = (id: string) =>
  cl()
    .post(`/client/purchases/${id}/sent`)
    .field('senderName', '홍길동')
    .attach('proof', PNG, 'transfer.png');
const review = (id: string, body: object) =>
  adm().post(`/checkout/purchases/${id}/review`).send(body);
const code = (r: { body: { code?: string; error?: { code: string } } }) =>
  r.body.error?.code ?? r.body.code;
const onHand = async () =>
  (await adm().get('/market/stock').expect(200)).body.items.find(
    (r: { productId: string }) => r.productId === cola,
  ).onHand as number;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Store Owner');
  other = await api.register('Other Owner');
  storeId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
  staff = await api.hireEmployee(storeId, owner, 'Cashier');
  await adm().put('/checkout/settings').send(SETTINGS).expect(200);
  cola = (
    await adm()
      .post('/market/products')
      .send({ name: 'Cola', anchorPrice: 2000, barcodes: [{ barcode: '8801234567893' }] })
      .expect(201)
  ).body.id;
  await adm()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: cola, quantity: 50 }] })
    .expect(200);
  client = await signUp('Dilnoza', '010-2323-4646');
  client2 = await signUp('Bekzod', '010-2323-4747');
  const link = (await adm().post('/checkout/link').expect(201)).body.link.token as string;
  for (const c of [client, client2])
    await cl(c).post(`/client/join/${storeId}/${link}`).send({}).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('Pay later', () => {
  let id = '';

  it('is off until an admin turns it on, and says so', async () => {
    expect((await cl().get(`/client/stores/${storeId}`).expect(200)).body.payLater).toBeNull();
    await fill(1);
    expect(code(await payLater().expect(409))).toBe('PAY_LATER_OFF');
    await adm()
      .put('/checkout/settings')
      .send({ ...SETTINGS, payLaterMax: 999 })
      .expect(400);
    await adm()
      .put('/checkout/settings')
      .send({ ...SETTINGS, payLaterDays: 15 })
      .expect(400);
    const s = await adm()
      .put('/checkout/settings')
      .send({ ...SETTINGS, payLater: true, payLaterMax: 10_000, payLaterDays: 2 })
      .expect(200);
    expect(s.body.settings).toMatchObject({ payLater: true, payLaterMax: 10_000, payLaterDays: 2 });
    // Saving another setting keeps it.
    const kept = await adm().put('/checkout/settings').send(SETTINGS).expect(200);
    expect(kept.body.settings.payLater).toBe(true);
  });

  it('opens after a first paid purchase here', async () => {
    const page = (await cl().get(`/client/stores/${storeId}`).expect(200)).body.payLater;
    expect(page).toEqual({
      max: 10_000,
      payBy: addDays(today(), 2),
      blocked: 'first',
      owingId: null,
    });
    expect(code(await payLater().expect(409))).toBe('PAY_LATER_FIRST');
    // The basket is untouched, so the ordinary Pay still works.
    const p = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body
      .purchase;
    expect(p).toMatchObject({ payLaterAt: null, payBy: null });
    await send(p.id).expect(200);
    await review(p.id, { decision: 'approve' }).expect(200);
  });

  it('has a limit, then lets the client leave with a pass and a date', async () => {
    await fill(6);
    expect(code(await payLater().expect(409))).toBe('PAY_LATER_TOO_MUCH');
    await cl().delete(`/client/stores/${storeId}/basket/lines`).expect(200);
    await fill(3);
    const p = (await payLater().expect(200)).body.purchase;
    id = p.id;
    expect(p).toMatchObject({
      status: 'pending_payment',
      transferAmount: 6000,
      payBy: addDays(today(), 2),
      sentAt: null,
    });
    expect(p.payLaterAt).toBeTruthy();
    expect(p.bank.accountNumber).toBe('123456-01-234567');

    const pass = (await cl().post(`/client/purchases/${id}/pass`).expect(200)).body;
    const check = (
      await api.as(staff, storeId).post('/checkout/passes/check').send({ code: pass.code })
    ).body;
    expect(check).toMatchObject({ valid: true, waiting: true, payBy: addDays(today(), 2) });
    // One purchase leaves once.
    expect(code(await cl().post(`/client/purchases/${id}/pass`).expect(409))).toBe('PASS_USED');
  });

  it('allows one unpaid purchase at a time, and only the store can undo it', async () => {
    await fill(1);
    expect(code(await payLater().expect(409))).toBe('PAY_LATER_OWING');
    expect((await cl().get(`/client/stores/${storeId}`).expect(200)).body.payLater).toMatchObject({
      blocked: 'owing',
      owingId: id,
    });
    expect(code(await cl().post(`/client/purchases/${id}/cancel`).expect(409))).toBe('PAY_LATER');
    await cl().delete(`/client/stores/${storeId}/basket/lines`).expect(200);
  });

  it('shows admins who owes, and nobody else', async () => {
    const list = (await adm().get('/checkout/pay-later').expect(200)).body;
    expect(list).toMatchObject({ on: true, max: 10_000, days: 2, owed: 6000, overdue: 0 });
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({
      id,
      amount: 6000,
      client: { userId: client.userId, name: 'Dilnoza' },
      payBy: addDays(today(), 2),
      overdue: false,
      sentAt: null,
      lines: [{ name: 'Cola', quantity: 3 }],
    });
    const sum = (await adm().get('/checkout/summary').expect(200)).body;
    expect(sum.payLater).toEqual({ on: true, owing: 1, overdue: 0 });
    expect(sum.waiting).toBe(0);
    await api.as(staff, storeId).get('/checkout/pay-later').expect(403);
    await api.as(other, storeId).get('/checkout/pay-later').expect(404);
    expect(
      (await api.as(other, otherId).get('/checkout/pay-later').expect(200)).body.items,
    ).toEqual([]);
    await api
      .as(other, otherId)
      .post(`/checkout/pay-later/${id}/settle`)
      .send({ result: 'paid' })
      .expect(404);
    await api
      .as(staff, storeId)
      .post(`/checkout/pay-later/${id}/settle`)
      .send({ result: 'paid' })
      .expect(403);
    await adm().post(`/checkout/pay-later/${id}/settle`).send({ result: 'gone' }).expect(400);
    await adm().post(`/checkout/pay-later/${id}/settle`).send({ result: 'returned' }).expect(400);
  });

  it('keeps it owed when a transfer did not arrive, and is paid once one does', async () => {
    const before = await onHand();
    await send(id).expect(200);
    expect(
      code(
        await adm().post(`/checkout/pay-later/${id}/settle`).send({ result: 'paid' }).expect(409),
      ),
    ).toBe('IN_TO_CHECK');
    const no = (await review(id, { decision: 'reject', reason: 'No money came in' }).expect(200))
      .body.purchase;
    expect(no).toMatchObject({ status: 'pending_payment', sentAt: null });
    expect((await cl().get(`/client/purchases/${id}`).expect(200)).body.purchase).toMatchObject({
      status: 'pending_payment',
      rejectReason: 'No money came in',
    });
    expect(await onHand()).toBe(before);
    await send(id).expect(200);
    const yes = (await review(id, { decision: 'approve' }).expect(200)).body.purchase;
    // Already left on its pass, so it is checked out too.
    expect(yes.status).toBe('checked');
    expect(await onHand()).toBe(before - 3);
    expect((await adm().get('/checkout/pay-later').expect(200)).body.items).toEqual([]);
  });

  it('settles by hand: cash, or the items came back', async () => {
    await fill(2);
    const cash = (await payLater().expect(200)).body.purchase.id as string;
    const before = await onHand();
    expect(
      (
        await adm()
          .post(`/checkout/pay-later/${cash}/settle`)
          .send({ result: 'paid', note: 'Cash' })
          .expect(200)
      ).body,
    ).toEqual({ id: cash, status: 'paid' });
    expect(await onHand()).toBe(before - 2);
    expect(
      code(
        await adm().post(`/checkout/pay-later/${cash}/settle`).send({ result: 'paid' }).expect(409),
      ),
    ).toBe('ALREADY_DECIDED');

    await fill(2);
    const back = (await payLater().expect(200)).body.purchase.id as string;
    await adm()
      .post(`/checkout/pay-later/${back}/settle`)
      .send({ result: 'returned', note: 'Brought back unopened' })
      .expect(200);
    expect(await onHand()).toBe(before - 2);
    const p = (await cl().get(`/client/purchases/${back}`).expect(200)).body.purchase;
    expect(p.status).toBe('cancelled');
    const rows = await auditFor(back, { organizationId: storeId, userId: owner.userId });
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(['client_purchase.pay', 'client_purchase.pay_later_returned']),
    );
  });

  it('reminds once, on the last day, in the daytime', async () => {
    await fill(1);
    const p = (await payLater().expect(200)).body.purchase as { id: string; payBy: string };
    const svc = app.get(PayLaterService, { strict: false });
    const at = (day: string, hour: string) => new Date(`${day}T${hour}:00+09:00`);
    expect(await svc.runDue(at(today(), '11:00'))).toBe(0);
    expect(await svc.runDue(at(p.payBy, '08:00'))).toBe(0);
    expect(await svc.runDue(at(p.payBy, '11:00'))).toBe(1);
    expect(await svc.runDue(at(p.payBy, '12:00'))).toBe(0);
    const told = await asOwner({ organizationId: storeId, userId: client.userId }, (tx) =>
      tx.notification.findMany({ where: { userId: client.userId, type: 'client.pay_later_due' } }),
    );
    expect(told).toHaveLength(1);
    expect(told[0]!.payload).toMatchObject({ purchaseId: p.id, amount: 2000, store: 'Halal Mart' });
  });
});
