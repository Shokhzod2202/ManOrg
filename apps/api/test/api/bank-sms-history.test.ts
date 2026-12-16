/**
 * Decided 2026-12-13 (owner, issue #51): More → Transfer History lists every real bank deposit of
 * one Seoul day, matched or not, newest first. "Not a deposit" messages never show or count.
 */
import { type INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDate } from '../../src/common/time';
import { Api, createTestApp, PNG, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let client: Session;
let storeId: string;
let otherId: string;
let distributorId: string;
let item: string;
let secret = '';

const BARCODE = '8801234500777';
const URL = '/checkout/bank-sms/history';
const adm = () => api.as(owner, storeId);
const cl = () => api.as(client);

interface Item {
  id: string;
  receivedAt: string;
  amount: number;
  depositor: string | null;
  result: string;
  matched: { kind: string; id: string; receiptNo: string; clientName: string | null } | null;
}

function sms(amount: number, name: string, mark: string): string {
  return `[KB]12/13 10:05\n${name}\n입금 ${amount.toLocaleString('en-US')}\n잔액 ${mark}`;
}

function postText(text: string) {
  return api.http
    .post(`/api/v1/bank-sms/${storeId}`)
    .query({ token: secret })
    .set('Content-Type', 'text/plain')
    .send(text);
}

/** Stores a message as the webhook would have, at a chosen time. */
async function put(
  org: string,
  at: string,
  result: string,
  amount: number | null,
  depositor: string | null = 'TESTER',
) {
  const row = await asOwner({ organizationId: org, userId: owner.userId }, (tx) =>
    tx.bankSmsMessage.create({
      data: {
        organizationId: org,
        messageHash: randomUUID(),
        rawBody: `RAW-SECRET-${randomUUID()}`,
        bank: 'kb',
        amount,
        depositor,
        result,
        createdAt: new Date(at),
      },
    }),
  );
  return row.id;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('History Owner');
  storeId = await api.createOrganization(owner, 'Deposit Mart', 'contractor');
  otherId = await api.createOrganization(owner, 'Next Door Mart', 'contractor');
  distributorId = await api.createOrganization(owner, 'Wholesale Co', 'distributor');
  staff = await api.hireEmployee(storeId, owner, 'Cashier');
  const imageKey = (
    await adm().post('/market/product-images').attach('file', PNG, 'p.png').expect(201)
  ).body.imageKey as string;
  item = (
    await adm()
      .post('/market/products')
      .send({ name: 'Tea', anchorPrice: 100000, barcodes: [{ barcode: BARCODE }], imageKey })
      .expect(201)
  ).body.id as string;
  await adm()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: item, quantity: 20 }] })
    .expect(200);
  await adm()
    .put('/checkout/settings')
    .send({
      bankName: 'KB국민은행',
      accountNumber: '123456-01-234567',
      accountHolder: 'Deposit Mart',
      autoApproveTransfers: false,
      // These tests scan from anywhere; the in-store rule has its own tests (decided 2026-12-16).
      scanAnywhere: true,
      autoApproveCoupons: false,
    })
    .expect(200);
  const email = 'shopper.history@client.test';
  const signed = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name: 'Malika', email, password: 'Password123!', phone: '010-3434-5656' })
    .expect(201);
  client = {
    userId: signed.body.user.id,
    email,
    name: 'Malika',
    accessToken: signed.body.tokens.accessToken,
    refreshToken: signed.body.tokens.refreshToken,
  };
  const link = (await adm().post('/checkout/link').expect(201)).body.link.token as string;
  await cl().post(`/client/join/${storeId}/${link}`).send({}).expect(200);
  secret = (await adm().post('/checkout/bank-sms/regenerate').expect(201)).body.settings
    .secret as string;
  await adm().put('/checkout/bank-sms').send({ bank: 'kb', enabled: true }).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('Transfer History (issue #51)', () => {
  it('is for store admins only', async () => {
    await api.http.get(`/api/v1${URL}`).set('X-Organization-Id', storeId).expect(401);
    await api.as(staff, storeId).get(URL).expect(403);
    await api.as(owner, distributorId).get(URL).expect(403);
  });

  it('refuses a date that is not a real day and a page that is too big', async () => {
    for (const date of ['2026-02-30', '2026-13-01', '14-12-2026', 'today'])
      await adm().get(URL).query({ date }).expect(400);
    await adm().get(URL).query({ limit: 101 }).expect(400);
    await adm().get(URL).query({ cursor: 'not-a-uuid' }).expect(400);
    await adm().get(URL).query({ date: '2028-02-29' }).expect(200);
  });

  it('opens on today in Seoul and names the client and receipt of each match', async () => {
    const priceId = (
      await adm().post('/checkout/app-prices').send({ productId: item, price: 4300 }).expect(201)
    ).body.id as string;
    await cl().post(`/client/stores/${storeId}/basket/lines`).send({ code: BARCODE }).expect(201);
    const pay = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body;
    const purchaseId = pay.purchase.id as string;
    await cl()
      .post(`/client/purchases/${purchaseId}/sent`)
      .field('senderName', '말리카')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    await adm().post(`/checkout/app-prices/${priceId}/end`).expect(200);
    expect((await postText(sms(4300, '말리카', 'BUY')).expect(200)).body).toMatchObject({
      result: 'approved',
      purchaseId,
    });

    const offerId = (
      await adm().post('/checkout/coupon-offers').send({ price: 7000, value: 8000 }).expect(201)
    ).body.offer.id as string;
    const order = (
      await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
    ).body.order;
    await cl()
      .post(`/client/coupon-orders/${order.id}/sent`)
      .field('senderName', '말리카')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    expect((await postText(sms(7000, '말리카', 'COUPON')).expect(200)).body).toMatchObject({
      result: 'approved',
      couponOrderId: order.id,
    });
    // A deposit nobody logged, and a message that is not a deposit at all.
    expect((await postText(sms(9900, 'NOBODY', 'LONE')).expect(200)).body.result).toBe('unmatched');
    expect((await postText('[KB] 출금 5,000원 잔액 1,000').expect(200)).body.result).toBe(
      'unparsed',
    );

    const res = await adm().get(URL).expect(200);
    expect(res.body.date).toBe(localDate('Asia/Seoul'));
    const items = res.body.items as Item[];
    expect(items.map((i) => i.amount)).toEqual([9900, 7000, 4300]);
    expect(items[0]).toMatchObject({ result: 'unmatched', depositor: 'NOBODY', matched: null });
    expect(items[1]).toMatchObject({
      result: 'approved',
      matched: { kind: 'coupon', id: order.id, clientName: 'Malika' },
    });
    expect(items[2]).toMatchObject({
      result: 'approved',
      matchKind: 'exact',
      matchLevel: 'normal',
      matched: { kind: 'purchase', id: purchaseId, clientName: 'Malika' },
    });
    expect(items[2]!.matched!.receiptNo).toMatch(/\S/);
    expect(res.body.summary).toEqual({
      count: 3,
      totalAmount: 21200,
      matched: 2,
      noMatch: 1,
      needsPerson: 0,
      autoConfirmOff: 0,
    });
    const blob = JSON.stringify(res.body);
    expect(blob).not.toContain(secret);
    expect(blob).not.toContain('잔액');
    expect(blob).not.toContain('rawBody');
    expect(blob).not.toContain('webhook');
    // The Settings list still shows every message, "Not a deposit" too.
    const recent = (await adm().get('/checkout/bank-sms').expect(200)).body.settings.messages;
    expect(recent.map((m: { result: string }) => m.result)).toContain('unparsed');
  });

  it('keeps to the Seoul day, 00:00 to 24:00, and leaves out what is not a deposit', async () => {
    // 2026-11-02 in Seoul runs from 2026-11-01T15:00Z to 2026-11-02T15:00Z.
    const first = await put(storeId, '2026-11-01T15:00:00.000Z', 'unmatched', 1000, 'FIRST');
    const last = await put(storeId, '2026-11-02T14:59:59.999Z', 'ambiguous', 2000, 'LAST');
    const off = await put(storeId, '2026-11-02T03:00:00.000Z', 'disabled', 3000, 'OFF');
    await put(storeId, '2026-11-01T14:59:59.999Z', 'unmatched', 4000, 'DAY BEFORE');
    await put(storeId, '2026-11-02T15:00:00.000Z', 'unmatched', 5000, 'DAY AFTER');
    await put(storeId, '2026-11-02T04:00:00.000Z', 'unparsed', null, null);
    await put(storeId, '2026-11-02T05:00:00.000Z', 'unparsed', 6000, 'ODD');
    await put(storeId, '2026-11-02T06:00:00.000Z', 'disabled', null, null);
    await put(storeId, '2026-11-02T07:00:00.000Z', 'ambiguous', null, null);
    await put(otherId, '2026-11-02T08:00:00.000Z', 'unmatched', 7000, 'OTHER STORE');

    const res = await adm().get(URL).query({ date: '2026-11-02' }).expect(200);
    expect(res.body.date).toBe('2026-11-02');
    expect((res.body.items as Item[]).map((i) => i.id)).toEqual([last, off, first]);
    expect(res.body.summary).toEqual({
      count: 3,
      totalAmount: 6000,
      matched: 0,
      noMatch: 1,
      needsPerson: 1,
      autoConfirmOff: 1,
    });
    expect(res.body.nextCursor).toBeNull();

    const next = await adm().get(URL).query({ date: '2026-11-03' }).expect(200);
    expect((next.body.items as Item[]).map((i) => i.depositor)).toEqual(['DAY AFTER']);
    const other = await api.as(owner, otherId).get(URL).query({ date: '2026-11-02' }).expect(200);
    expect((other.body.items as Item[]).map((i) => i.depositor)).toEqual(['OTHER STORE']);
  });

  it('shows an empty day with a zero summary', async () => {
    const res = await adm().get(URL).query({ date: '2026-10-01' }).expect(200);
    expect(res.body).toEqual({
      date: '2026-10-01',
      summary: {
        count: 0,
        totalAmount: 0,
        matched: 0,
        noMatch: 0,
        needsPerson: 0,
        autoConfirmOff: 0,
      },
      items: [],
      nextCursor: null,
    });
  });

  it('pages through a day once each, in order, with the whole-day summary on every page', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      // Two pairs share a time, so the id breaks the tie.
      const at = new Date(Date.UTC(2026, 10, 10, 1, Math.floor(i / 2) * 10)).toISOString();
      ids.push(await put(storeId, at, 'unmatched', 100 * (i + 1), `P${i}`));
    }
    await put(storeId, '2026-11-10T02:00:00.000Z', 'unparsed', null, null);
    const seen: Item[] = [];
    let cursor: string | undefined;
    for (let pages = 0; pages < 10; pages += 1) {
      const res = await adm()
        .get(URL)
        .query({ date: '2026-11-10', limit: 3, ...(cursor ? { cursor } : {}) })
        .expect(200);
      expect(res.body.summary).toMatchObject({ count: 7, totalAmount: 2800, noMatch: 7 });
      expect((res.body.items as Item[]).length).toBeLessThanOrEqual(3);
      seen.push(...(res.body.items as Item[]));
      cursor = res.body.nextCursor ?? undefined;
      if (!cursor) break;
    }
    expect(seen).toHaveLength(7);
    expect(new Set(seen.map((i) => i.id)).size).toBe(7);
    const order = [...seen].sort(
      (a, b) =>
        Date.parse(b.receivedAt) - Date.parse(a.receivedAt) ||
        (b.id < a.id ? -1 : b.id > a.id ? 1 : 0),
    );
    expect(seen.map((i) => i.id)).toEqual(order.map((i) => i.id));
    expect(new Set(seen.map((i) => i.id))).toEqual(new Set(ids));
  });

  it('changes nothing it reads', async () => {
    const before = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.bankSmsMessage.findMany({ where: { organizationId: storeId }, orderBy: { id: 'asc' } }),
    );
    await adm().get(URL).expect(200);
    await adm().get(URL).query({ date: '2026-11-02' }).expect(200);
    const after = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.bankSmsMessage.findMany({ where: { organizationId: storeId }, orderBy: { id: 'asc' } }),
    );
    expect(after).toEqual(before);
  });
});
