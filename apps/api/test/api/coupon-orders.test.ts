/**
 * Decided 2026-12-24 (owner): coupon purchases apart from purchase transfers, with a day, week or
 * month history, and a "To glance at" list of coupons a bank SMS approved on their own.
 * "Something's wrong" puts one on hold and never takes coupon money back.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { periodRange } from '../../src/checkout/coupon-orders.service';
import { Api, auditFor, createTestApp, PNG, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let storeId: string;
let otherId: string;
let distId: string;
let client: Session;
let offerId: string;
let secret = '';

const adm = () => api.as(owner, storeId);
const emp = () => api.as(staff, storeId);
const cl = () => api.as(client);

function sms(amount: number, name: string, mark: string): string {
  return `[KB]12/11 14:23\n${name}\n입금 ${amount.toLocaleString('en-US')}\n잔액 ${mark}`;
}

async function buyCoupon(): Promise<string> {
  const order = (
    await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
  ).body.order;
  await cl()
    .post(`/client/coupon-orders/${order.id}/sent`)
    .field('senderName', '홍길동')
    .attach('proof', PNG, 'transfer.png')
    .expect(200);
  return order.id as string;
}

async function balance(): Promise<number> {
  const rows = (await cl().get('/client/coupons').expect(200)).body.balances as {
    balance: number;
  }[];
  return rows.reduce((n, r) => n + r.balance, 0);
}

let bySms: string;
let byHand: string;
let rejected: string;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Store Owner');
  storeId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(owner, 'Other Mart', 'contractor');
  distId = await api.createOrganization(owner, 'Wholesale', 'distributor');
  staff = await api.hireEmployee(storeId, owner, 'Cashier');
  await adm()
    .put('/checkout/settings')
    .send({
      bankName: 'KB국민은행',
      accountNumber: '123456-01-234567',
      accountHolder: 'Halal Mart',
      autoApproveTransfers: false,
      scanAnywhere: true,
      autoApproveCoupons: false,
    })
    .expect(200);
  const email = 'shopper.coupons@client.test';
  const signed = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name: 'Dilnoza', email, password: 'Password123!', phone: '010-2323-4646' })
    .expect(201);
  client = {
    userId: signed.body.user.id,
    email,
    name: 'Dilnoza',
    accessToken: signed.body.tokens.accessToken,
    refreshToken: signed.body.tokens.refreshToken,
  };
  const link = (await adm().post('/checkout/link').expect(201)).body.link.token as string;
  await cl().post(`/client/join/${storeId}/${link}`).send({}).expect(200);
  secret = (await adm().post('/checkout/bank-sms/regenerate').expect(201)).body.settings
    .secret as string;
  await adm()
    .put('/checkout/bank-sms')
    .send({ bank: 'kb', enabled: true, nameLevel: 'normal' })
    .expect(200);
  offerId = (
    await adm().post('/checkout/coupon-offers').send({ price: 8000, value: 9000 }).expect(201)
  ).body.offer.id as string;

  bySms = await buyCoupon();
  await api.http
    .post(`/api/v1/bank-sms/${storeId}`)
    .query({ token: secret })
    .set('Content-Type', 'text/plain')
    .send(sms(8000, '홍길동', 'C1'))
    .expect(200);
  byHand = await buyCoupon();
  await adm()
    .post(`/checkout/coupon-orders/${byHand}/review`)
    .send({ decision: 'approve' })
    .expect(200);
  rejected = await buyCoupon();
  await adm()
    .post(`/checkout/coupon-orders/${rejected}/review`)
    .send({ decision: 'reject', reason: 'No money came in' })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('coupon purchases apart', () => {
  it('works out day, week (Monday first) and month', () => {
    expect(periodRange('day', '2026-12-24')).toEqual({ from: '2026-12-24', to: '2026-12-25' });
    expect(periodRange('week', '2026-12-24')).toEqual({ from: '2026-12-21', to: '2026-12-28' });
    expect(periodRange('week', '2026-12-27')).toEqual({ from: '2026-12-21', to: '2026-12-28' });
    expect(periodRange('month', '2026-12-24')).toEqual({ from: '2026-12-01', to: '2027-01-01' });
    expect(periodRange('month', '2027-02-10')).toEqual({ from: '2027-02-01', to: '2027-03-01' });
  });

  it("lists today's coupons with the money received, value given, used and unused", async () => {
    const res = (await adm().get('/checkout/coupon-orders').expect(200)).body;
    expect(res).toMatchObject({ period: 'day', filter: 'all' });
    expect(res.from).toBe(res.to);
    expect(res.items).toHaveLength(3);
    expect(res.summary).toEqual({
      bought: 2,
      received: 16000,
      valueGiven: 18000,
      used: 0,
      unused: 18000,
      rejected: 1,
    });
    expect(res.open).toEqual({ toGlance: 1, onHold: 0, waiting: 0 });
    const sms = res.items.find((i: { id: string }) => i.id === bySms);
    expect(sms).toMatchObject({
      state: 'to_glance',
      autoApproved: true,
      glancedAt: null,
      held: null,
      price: 8000,
      value: 9000,
      client: { userId: client.userId, name: 'Dilnoza' },
      sms: { amount: 8000, depositor: '홍길동', matchKind: 'exact' },
    });
    expect(sms.proof.url).toBeTruthy();
    expect(res.items.find((i: { id: string }) => i.id === byHand)).toMatchObject({
      state: 'approved',
      autoApproved: false,
      reviewedBy: 'Store Owner',
    });
    expect(res.items.find((i: { id: string }) => i.id === rejected)).toMatchObject({
      state: 'rejected',
      rejectReason: 'No money came in',
    });
  });

  it('filters, and the week and month hold today', async () => {
    const glance = (await adm().get('/checkout/coupon-orders?filter=to_glance').expect(200)).body;
    expect(glance.items.map((i: { id: string }) => i.id)).toEqual([bySms]);
    const no = (await adm().get('/checkout/coupon-orders?filter=rejected').expect(200)).body;
    expect(no.items.map((i: { id: string }) => i.id)).toEqual([rejected]);
    const yes = (await adm().get('/checkout/coupon-orders?filter=approved').expect(200)).body;
    expect(yes.items).toHaveLength(2);
    for (const period of ['week', 'month']) {
      const r = (await adm().get(`/checkout/coupon-orders?period=${period}`).expect(200)).body;
      expect(r.items).toHaveLength(3);
      expect(r.from < r.to).toBe(true);
    }
    // A day with nothing: history is empty, the open counts stay.
    const old = (await adm().get('/checkout/coupon-orders?day=2020-01-01').expect(200)).body;
    expect(old.items).toEqual([]);
    expect(old.summary.received).toBe(0);
    expect(old.open.toGlance).toBe(1);
    // The open list ignores the period.
    const oldGlance = (
      await adm().get('/checkout/coupon-orders?day=2020-01-01&filter=to_glance').expect(200)
    ).body;
    expect(oldGlance.items).toHaveLength(1);
  });

  it('puts a coupon on hold with a note, without taking money back, then looks right', async () => {
    const before = await balance();
    const empty = await adm()
      .post(`/checkout/coupon-orders/${bySms}/glance`)
      .send({ result: 'something_wrong' })
      .expect(400);
    expect(JSON.stringify(empty.body)).toContain('note');
    const held = await emp()
      .post(`/checkout/coupon-orders/${bySms}/glance`)
      .send({ result: 'something_wrong', note: 'Bank shows 7,000 only' })
      .expect(200);
    expect(held.body.order).toMatchObject({
      state: 'on_hold',
      glancedAt: null,
      held: { note: 'Bank shows 7,000 only' },
    });
    expect(await balance()).toBe(before);
    const twice = await adm()
      .post(`/checkout/coupon-orders/${bySms}/glance`)
      .send({ result: 'something_wrong', note: 'again' })
      .expect(409);
    expect(twice.body.error.code).toBe('ALREADY_HELD');
    const list = (await adm().get('/checkout/coupon-orders?filter=on_hold').expect(200)).body;
    expect(list.items[0]).toMatchObject({
      id: bySms,
      state: 'on_hold',
      held: { by: 'Cashier', note: 'Bank shows 7,000 only' },
    });
    expect(list.open).toEqual({ toGlance: 0, onHold: 1, waiting: 0 });

    const ok = await adm()
      .post(`/checkout/coupon-orders/${bySms}/glance`)
      .send({ result: 'looks_right', note: 'Checked the bank app' })
      .expect(200);
    expect(ok.body.order.state).toBe('approved');
    expect(ok.body.order.glancedAt).toBeTruthy();
    expect(await balance()).toBe(before);
    const done = await adm()
      .post(`/checkout/coupon-orders/${bySms}/glance`)
      .send({ result: 'looks_right' })
      .expect(409);
    expect(done.body.error.code).toBe('NOT_TO_GLANCE');

    const rows = await auditFor(bySms, { organizationId: storeId, userId: owner.userId });
    expect(rows.find((r) => r.action === 'coupon_order.hold')).toMatchObject({
      after: { heldNote: 'Bank shows 7,000 only' },
    });
    expect(rows.find((r) => r.action === 'coupon_order.glance_ok')).toMatchObject({
      after: { note: 'Checked the bank app' },
    });
  });

  it('refuses a coupon a person approved, and one that was rejected', async () => {
    for (const id of [byHand, rejected]) {
      const r = await adm()
        .post(`/checkout/coupon-orders/${id}/glance`)
        .send({ result: 'looks_right' })
        .expect(409);
      expect(r.body.error.code).toBe('NOT_TO_GLANCE');
    }
  });

  it('validates the query and the body', async () => {
    await adm().get('/checkout/coupon-orders?period=year').expect(400);
    await adm().get('/checkout/coupon-orders?day=24-12-2026').expect(400);
    await adm().get('/checkout/coupon-orders?filter=mine').expect(400);
    await adm().get('/checkout/coupon-orders?extra=1').expect(400);
    await adm()
      .post(`/checkout/coupon-orders/${bySms}/glance`)
      .send({ result: 'maybe' })
      .expect(400);
    await adm()
      .post(`/checkout/coupon-orders/not-a-uuid/glance`)
      .send({ result: 'looks_right' })
      .expect(400);
    await adm()
      .post(`/checkout/coupon-orders/00000000-0000-4000-8000-000000000000/glance`)
      .send({ result: 'looks_right' })
      .expect(404);
  });

  it('keeps each store to its own coupons', async () => {
    await api.http.get('/api/v1/checkout/coupon-orders').expect(401);
    const other = (await api.as(owner, otherId).get('/checkout/coupon-orders').expect(200)).body;
    expect(other.items).toEqual([]);
    expect(other.summary.unused).toBe(0);
    expect(other.open).toEqual({ toGlance: 0, onHold: 0, waiting: 0 });
    await api
      .as(owner, otherId)
      .post(`/checkout/coupon-orders/${byHand}/glance`)
      .send({ result: 'looks_right' })
      .expect(404);
    await api.as(owner, distId).get('/checkout/coupon-orders').expect(403);
    await api.as(client, storeId).get('/checkout/coupon-orders').expect(404); // not a member: the store is hidden
  });
});
