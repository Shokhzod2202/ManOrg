/**
 * Decided 2026-12-11: a deposit SMS confirms a pending bank transfer only when the amount, the
 * sender name and a single candidate inside 48 hours all agree. The same message twice does nothing.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signBody } from '../../src/checkout/bank-sms.crypto';
import { Api, auditFor, createTestApp, PNG, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let storeId: string;
let otherId: string;
let client: Session;
let item: string;
let secret = '';
let priceId: string | null = null;

const BARCODE = '8801234500500';
const adm = () => api.as(owner, storeId);
const emp = () => api.as(staff, storeId);
const cl = () => api.as(client);

function sms(amount: number, name: string, mark: string): string {
  return `[KB]12/11 14:23\n${name}\n입금 ${amount.toLocaleString('en-US')}\n잔액 ${mark}`;
}

function postText(text: string, token = secret, org = storeId) {
  return api.http
    .post(`/api/v1/bank-sms/${org}`)
    .query({ token })
    .set('Content-Type', 'text/plain')
    .send(text);
}

async function buy(sender: string, amount: number): Promise<string> {
  if (priceId) await adm().post(`/checkout/app-prices/${priceId}/end`).expect(200);
  priceId = (
    await adm().post('/checkout/app-prices').send({ productId: item, price: amount }).expect(201)
  ).body.id as string;
  await cl().post(`/client/stores/${storeId}/basket/lines`).send({ code: BARCODE }).expect(201);
  const pay = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body;
  expect(pay.purchase.transferAmount).toBe(amount);
  const id = pay.purchase.id as string;
  await cl()
    .post(`/client/purchases/${id}/sent`)
    .field('senderName', sender)
    .attach('proof', PNG, 'transfer.png')
    .expect(200);
  return id;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Store Owner');
  storeId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(owner, 'Other Mart', 'contractor');
  staff = await api.hireEmployee(storeId, owner, 'Cashier');
  const imageKey = (
    await adm().post('/market/product-images').attach('file', PNG, 'p.png').expect(201)
  ).body.imageKey as string;
  item = (
    await adm()
      .post('/market/products')
      .send({ name: 'Cola', anchorPrice: 100000, barcodes: [{ barcode: BARCODE }], imageKey })
      .expect(201)
  ).body.id as string;
  await adm()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: item, quantity: 80 }] })
    .expect(200);
  await adm()
    .put('/checkout/settings')
    .send({
      bankName: 'KB국민은행',
      accountNumber: '123456-01-234567',
      accountHolder: 'Halal Mart',
      autoApproveTransfers: false,
      // These tests scan from anywhere; the in-store rule has its own tests (decided 2026-12-16).
      scanAnywhere: true,
      autoApproveCoupons: false,
    })
    .expect(200);
  const email = 'shopper.bank.sms@client.test';
  const signed = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name: 'Dilnoza', email, password: 'Password123!', phone: '010-2323-4545' })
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
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('bank SMS auto-confirm', () => {
  it('is store-admin only, and stays off until a webhook exists', async () => {
    await emp().get('/checkout/bank-sms').expect(403);
    const off = await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true })
      .expect(422);
    expect(off.body.error.code).toBe('NO_WEBHOOK');
    await postText('입금 1,000원\n입금자: 홍길동', 'nope').expect(404);
  });

  it('makes a secret that is stored hashed and encrypted, never in the audit log', async () => {
    const made = await adm().post('/checkout/bank-sms/regenerate').expect(201);
    secret = made.body.settings.secret as string;
    expect(secret.length).toBeGreaterThan(20);
    expect(made.body.settings.webhookUrl).toContain(
      `/api/v1/bank-sms/${storeId}?token=${encodeURIComponent(secret)}`,
    );
    expect(made.body.settings).toMatchObject({
      suggestedBank: 'kb',
      enabled: false,
      configured: true,
      windowHours: 48,
    });
    const row = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.checkoutSettings.findUniqueOrThrow({ where: { organizationId: storeId } }),
    );
    expect(row.bankSmsSecretHash).not.toBe(secret);
    expect(row.bankSmsSecretEnc).not.toContain(secret);
    expect(row.bankSmsSecretHash).toMatch(/^[0-9a-f]{64}$/);
    const audits = await auditFor(row.id, { organizationId: storeId, userId: owner.userId });
    const blob = JSON.stringify(audits);
    expect(blob).not.toContain(secret);
    expect(blob).toContain('checkout_settings.bank_sms_secret');
    const wrong = await postText(sms(5000, '홍길동', 'WRONG'), 'not-the-secret');
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('UNAUTHENTICATED');
    const other = await api.as(owner, otherId).post('/checkout/bank-sms/regenerate').expect(201);
    const foreign = await postText(sms(5000, '홍길동', 'FOREIGN'), other.body.settings.secret);
    expect(foreign.status).toBe(401);
  });

  it('stores a message while auto-confirm is off and does not approve', async () => {
    await adm().put('/checkout/bank-sms').send({ bank: 'kb', enabled: false }).expect(200);
    const id = await buy('홍길동', 5100);
    const res = await postText(sms(5100, '홍길동', 'OFF')).expect(200);
    expect(res.body).toMatchObject({
      ok: true,
      duplicate: false,
      result: 'disabled',
      amount: 5100,
      depositor: '홍길동',
      purchaseId: null,
    });
    const waiting = (await adm().get('/checkout/transfers').expect(200)).body.purchases;
    expect(waiting.find((p: { id: string }) => p.id === id)).toMatchObject({
      status: 'pending_payment',
      smsReceived: false,
    });
  });

  it('approves the one exact match, tells the client, and ignores the same message again', async () => {
    await adm().put('/checkout/bank-sms').send({ bank: 'kb', enabled: true }).expect(200);
    const before = await stock();
    const id = await buy('홍길동', 5200);
    const text = sms(5200, '홍길동', 'EXACT');
    const res = await postText(text).expect(200);
    expect(res.body).toMatchObject({
      duplicate: false,
      result: 'approved',
      amount: 5200,
      depositor: '홍길동',
      purchaseId: id,
      matchKind: 'exact',
      matchLevel: 'normal',
    });
    expect(JSON.stringify(res.body)).not.toContain(secret);
    const transfers = (await adm().get('/checkout/transfers').expect(200)).body;
    expect(transfers.purchases.find((p: { id: string }) => p.id === id)).toBeUndefined();
    expect(transfers.notChecked.purchases.find((p: { id: string }) => p.id === id)).toMatchObject({
      status: 'paid',
      autoApproved: true,
    });
    expect(await stock()).toBe(before - 1);
    const told = await asOwner({ organizationId: storeId, userId: client.userId }, (tx) =>
      tx.notification.findMany({
        where: { userId: client.userId, organizationId: storeId, type: 'client.transfer_approved' },
      }),
    );
    expect(told.map((n) => n.payload)).toContainEqual(
      expect.objectContaining({ purchaseId: id, amount: 5200 }),
    );
    const rows = await auditFor(id, { organizationId: storeId, userId: owner.userId });
    const entry = rows.find((r) => r.action === 'client_purchase.sms_auto_approve');
    expect(entry).toMatchObject({
      actorType: 'user',
      actorId: '00000000-0000-4000-8000-000000000000',
      after: { matchKind: 'exact', level: 'normal' },
    });
    expect(JSON.stringify(entry)).not.toContain(secret);
    const again = await postText(text).expect(200);
    expect(again.body).toMatchObject({ duplicate: true, result: 'approved', purchaseId: id });
    expect(await stock()).toBe(before - 1);
  });

  it('flags an amount mismatch and leaves the transfer pending', async () => {
    const id = await buy('홍길동', 5300);
    const res = await postText(sms(1111, '홍길동', 'AMOUNT')).expect(200);
    expect(res.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    const row = (await adm().get('/checkout/transfers').expect(200)).body.purchases.find(
      (p: { id: string }) => p.id === id,
    );
    expect(row).toMatchObject({ status: 'pending_payment', smsReceived: true });
  });

  it('flags a name mismatch and leaves the transfer pending', async () => {
    const id = await buy('홍길동', 5400);
    const res = await postText(sms(5400, '김철수', 'NAME')).expect(200);
    expect(res.body.result).toBe('ambiguous');
    const row = (await adm().get('/checkout/transfers').expect(200)).body.purchases.find(
      (p: { id: string }) => p.id === id,
    );
    expect(row).toMatchObject({ status: 'pending_payment', smsReceived: true });
  });

  it('flags two exact candidates and approves neither', async () => {
    const a = await buy('홍길동', 5500);
    const b = await buy('홍길동', 5500);
    const res = await postText(sms(5500, '홍길동', 'TWO')).expect(200);
    expect(res.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    const waiting = (await adm().get('/checkout/transfers').expect(200)).body.purchases;
    for (const id of [a, b]) {
      expect(waiting.find((p: { id: string }) => p.id === id)).toMatchObject({
        status: 'pending_payment',
        smsReceived: true,
      });
    }
  });

  it('does not approve a match older than 48 hours', async () => {
    await clearPending();
    const id = await buy('홍길동', 5600);
    await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.clientPurchase.update({
        where: { id },
        data: { sentAt: new Date(Date.now() - 49 * 3_600_000) },
      }),
    );
    const res = await postText(sms(5600, '홍길동', 'OLD')).expect(200);
    expect(res.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    const row = (await adm().get('/checkout/transfers').expect(200)).body.purchases.find(
      (p: { id: string }) => p.id === id,
    );
    expect(row).toMatchObject({ status: 'pending_payment', smsReceived: true });
  });

  it('approves a coupon order the same way, and stays quiet when a purchase matches too', async () => {
    const offerId = (
      await adm().post('/checkout/coupon-offers').send({ price: 8000, value: 9000 }).expect(201)
    ).body.offer.id as string;
    const order = (
      await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
    ).body.order;
    await cl()
      .post(`/client/coupon-orders/${order.id}/sent`)
      .field('senderName', '홍길동')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    const ok = await postText(sms(8000, '홍길동', 'COUPON')).expect(200);
    expect(ok.body).toMatchObject({
      result: 'approved',
      couponOrderId: order.id,
      purchaseId: null,
    });
    const balance = (await cl().get('/client/coupons').expect(200)).body.balances;
    expect(balance).toMatchObject([{ balance: 9000 }]);
    const couponAudit = await auditFor(order.id, {
      organizationId: storeId,
      userId: owner.userId,
    });
    expect(couponAudit.some((r) => r.action === 'coupon_order.sms_auto_approve')).toBe(true);

    const purchase = await buy('홍길동', 8000);
    const second = (
      await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
    ).body.order;
    await cl()
      .post(`/client/coupon-orders/${second.id}/sent`)
      .field('senderName', '홍길동')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    const both = await postText(sms(8000, '홍길동', 'BOTH')).expect(200);
    expect(both.body).toMatchObject({ result: 'ambiguous', purchaseId: null, couponOrderId: null });
    const transfers = (await adm().get('/checkout/transfers').expect(200)).body;
    expect(transfers.purchases.find((p: { id: string }) => p.id === purchase)).toMatchObject({
      smsReceived: true,
      status: 'pending_payment',
    });
    expect(transfers.couponOrders.find((o: { id: string }) => o.id === second.id)).toMatchObject({
      smsReceived: true,
      status: 'pending_payment',
    });
  });

  it('accepts an HMAC signature and a JSON body, and hides the raw text from the log', async () => {
    const id = await buy('PARK MIN', 4242);
    const text = `입금 4,242원\n입금자: PARK MIN\n잔액 RAWKEEP4242`;
    const raw = Buffer.from(text, 'utf8');
    const hmac = await api.http
      .post(`/api/v1/bank-sms/${storeId}`)
      .set('Content-Type', 'text/plain')
      .set('X-Bank-Sms-Signature', `sha256=${signBody(secret, raw)}`)
      .send(text)
      .expect(200);
    expect(hmac.body).toMatchObject({ result: 'approved', purchaseId: id, depositor: 'PARK MIN' });

    const jsonId = await buy('PARK MIN', 4343);
    const json = await api.http
      .post(`/api/v1/bank-sms/${storeId}`)
      .query({ token: secret })
      .set('Content-Type', 'application/json')
      .send({ text: '입금 4,343원\n입금자: PARK MIN', extra: 'ignored' })
      .expect(200);
    expect(json.body).toMatchObject({ result: 'approved', purchaseId: jsonId });

    const log = (await adm().get('/checkout/bank-sms').expect(200)).body.settings;
    const shown = JSON.stringify(log.messages);
    expect(shown).not.toContain('RAWKEEP4242');
    expect(shown).toContain('PARK MIN');
    expect(log.messages[0]).toMatchObject({
      result: 'approved',
      amount: 4343,
      matchKind: 'exact',
      matchLevel: 'normal',
    });
    expect(log.nameLevel).toBe('normal');
  });

  it('at high, approves a cut-off name or a family name, and leaves a first name for a person', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'high' })
      .expect(200);
    const full = await buy('Shokhzod Khaydarov', 7100);
    const cut = await postText(sms(7100, 'SHOKHZODKHAYDA', 'HIGH1')).expect(200);
    expect(cut.body).toMatchObject({
      result: 'approved',
      matchKind: 'truncated',
      matchLevel: 'high',
      matchScore: 100,
      amountDiffers: false,
      purchaseId: full,
    });
    // Decided 2026-12-24 (owner): High needs 50%; KHAYDAROV is 9 of 17 letters.
    const family = await buy('Shokhzod Khaydarov', 7200);
    const half = await postText(sms(7200, 'KHAYDAROV', 'HIGH2')).expect(200);
    expect(half.body).toMatchObject({ result: 'approved', matchScore: 53, purchaseId: family });
    // SHOKHZOD alone is 8 of 17: below 50%.
    const first = await buy('Shokhzod Khaydarov', 7300);
    const short = await postText(sms(7300, 'SHOKHZOD', 'HIGH3')).expect(200);
    expect(short.body).toMatchObject({ result: 'ambiguous', matchKind: null, purchaseId: null });
    const waiting = (await adm().get('/checkout/transfers').expect(200)).body.purchases;
    expect(waiting.find((p: { id: string }) => p.id === first)).toMatchObject({
      status: 'pending_payment',
      smsReceived: true,
    });
    // High needs the exact amount.
    const exact = await buy('Shokhzod Khaydarov', 7700);
    const less = await postText(sms(7690, 'SHOKHZOD KHAYDAROV', 'HIGH4')).expect(200);
    expect(less.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    expect(
      (await adm().get('/checkout/transfers').expect(200)).body.purchases.find(
        (p: { id: string }) => p.id === exact,
      ).status,
    ).toBe('pending_payment');
  });

  it('at normal, approves a family name that covers about half', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'normal' })
      .expect(200);
    const id = await buy('Shokhzod Khaydarov', 7300);
    const res = await postText(sms(7300, 'KHAYDAROV', 'NORM')).expect(200);
    expect(res.body).toMatchObject({
      result: 'approved',
      matchKind: 'partial',
      matchLevel: 'normal',
      matchScore: 53,
      purchaseId: id,
    });
  });

  it('at low, approves any name with the amount and time, and flags two orders in the band', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'low' })
      .expect(200);
    // Decided 2026-12-24 (owner): Low needs no name match.
    const id = await buy('홍길동', 7400);
    const res = await postText(sms(7400, 'KIM CHULSU', 'LOW1')).expect(200);
    expect(res.body).toMatchObject({
      result: 'approved',
      matchKind: 'name_mismatch',
      matchScore: 0,
      purchaseId: id,
    });

    const a = await buy('Shokhzod Khaydarov', 7500);
    const b = await buy('Kim Park', 7500);
    const both = await postText(sms(7500, 'OTHER NAME', 'LOW2')).expect(200);
    expect(both.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    const again = (await adm().get('/checkout/transfers').expect(200)).body.purchases;
    expect(again.find((p: { id: string }) => p.id === a).smsReceived).toBe(true);
    expect(again.find((p: { id: string }) => p.id === b).smsReceived).toBe(true);
  });

  it('at low and normal, approves a deposit from 95% and marks that the amount differs', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'low' })
      .expect(200);
    const close = await buy('홍길동', 5900);
    const paid = await postText(sms(5700, '홍길동', 'BAND1')).expect(200);
    expect(paid.body).toMatchObject({
      result: 'approved',
      purchaseId: close,
      amount: 5700,
      amountDiffers: true,
      matchLevel: 'low',
      matchScore: 100,
    });
    const transfers = (await adm().get('/checkout/transfers').expect(200)).body;
    expect(
      transfers.notChecked.purchases.find((p: { id: string }) => p.id === close),
    ).toMatchObject({
      amountDiffers: true,
      smsDepositAmount: 5700,
      transferAmount: 5900,
      autoApproved: true,
      status: 'paid',
    });
    const rows = await auditFor(close, { organizationId: storeId, userId: owner.userId });
    expect(rows.find((r) => r.action === 'client_purchase.sms_auto_approve')?.after).toMatchObject({
      amountDiffers: true,
      smsAmount: 5700,
      amount: 5900,
      matchScore: 100,
      level: 'low',
    });
    const told = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.notification.findMany({
        where: { organizationId: storeId, type: 'checkout.name_mismatch' },
      }),
    );
    expect(
      told.some((n) => {
        const payload = n.payload as {
          purchaseId?: string;
          paid?: number;
          amountDiffers?: boolean;
        };
        return (
          payload.purchaseId === close && payload.paid === 5700 && payload.amountDiffers === true
        );
      }),
    ).toBe(true);
    const log = (await adm().get('/checkout/bank-sms').expect(200)).body.settings.messages;
    expect(log[0]).toMatchObject({
      amount: 5700,
      amountDiffers: true,
      matchScore: 100,
      matchLevel: 'low',
    });

    const miss = await buy('홍길동', 10000);
    const far = await postText(sms(9400, '홍길동', 'BAND2')).expect(200);
    expect(far.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    const pending = (await adm().get('/checkout/transfers').expect(200)).body.purchases;
    expect(pending.find((p: { id: string }) => p.id === miss)).toMatchObject({
      status: 'pending_payment',
      smsReceived: true,
    });

    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'normal' })
      .expect(200);
    const normalOrder = await buy('홍길동', 5550);
    const near = await postText(sms(5500, '홍길동', 'BAND3')).expect(200);
    expect(near.body).toMatchObject({
      result: 'approved',
      purchaseId: normalOrder,
      amountDiffers: true,
    });
  });

  it('approves a deposit that arrived before the buyer pressed sent, and uses it once', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'normal' })
      .expect(200);
    const id = await orderOnly(6100);
    const early = await postText(sms(6100, '홍길동', 'EARLY')).expect(200);
    expect(early.body.purchaseId).toBeNull();
    expect(['unmatched', 'ambiguous']).toContain(early.body.result);
    await markSent(id, '홍길동');
    const transfers = (await adm().get('/checkout/transfers').expect(200)).body;
    expect(transfers.notChecked.purchases.find((p: { id: string }) => p.id === id)).toMatchObject({
      status: 'paid',
      autoApproved: true,
    });
    const second = await orderOnly(6100);
    await markSent(second, '홍길동');
    const waiting = (await adm().get('/checkout/transfers').expect(200)).body.purchases;
    expect(waiting.find((p: { id: string }) => p.id === second)).toMatchObject({
      status: 'pending_payment',
    });
  });

  it('links the waiting message when a person approves the transfer (24 Dec)', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'normal' })
      .expect(200);
    const id = await buy('Kim Jisoo', 31234);
    const waiting = await postText(sms(31234, 'PARK MIN', 'BYHAND')).expect(200);
    expect(waiting.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    await adm().post(`/checkout/purchases/${id}/review`).send({ decision: 'approve' }).expect(200);
    const log = (await adm().get('/checkout/bank-sms').expect(200)).body.settings.messages;
    const linked = log.find(
      (m: { amount: number; depositor: string }) =>
        m.amount === 31234 && m.depositor === 'PARK MIN',
    );
    expect(linked).toMatchObject({ result: 'approved', matchKind: 'by_hand', matchLevel: null });
    const rows = await auditFor(id, { organizationId: storeId, userId: owner.userId });
    expect(rows.find((r) => r.action === 'client_purchase.approve')?.after).toMatchObject({
      status: 'paid',
      bankSmsMessageId: linked.id,
    });
    // A message used by hand is not used again.
    const next = await buy('Kim Jisoo', 31234);
    await adm()
      .post(`/checkout/purchases/${next}/review`)
      .send({ decision: 'approve' })
      .expect(200);
    const after = await auditFor(next, { organizationId: storeId, userId: owner.userId });
    expect(after.find((r) => r.action === 'client_purchase.approve')?.after).not.toHaveProperty(
      'bankSmsMessageId',
    );
  });

  it('reparses a stored 농협 message when the buyer marks the transfer sent', async () => {
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'nh', enabled: true, nameLevel: 'normal' })
      .expect(200);
    const id = await orderOnly(100);
    await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.bankSmsMessage.create({
        data: {
          organizationId: storeId,
          messageHash: 'stored-nh-100',
          rawBody: `[Web발신]
농협 입금100원
12/12 01:42
356-****-1815-03
KHAYDAROV 잔액
1,225,460원`,
          bank: 'nh',
          amount: null,
          depositor: null,
          result: 'unparsed',
        },
      }),
    );
    await markSent(id, 'Shokhzod Khaydarov');
    const transfers = (await adm().get('/checkout/transfers').expect(200)).body;
    expect(transfers.notChecked.purchases.find((p: { id: string }) => p.id === id)).toMatchObject({
      status: 'paid',
      autoApproved: true,
    });
    const log = (await adm().get('/checkout/bank-sms').expect(200)).body.settings.messages;
    expect(
      log.find((m: { depositor: string | null }) => m.depositor === 'KHAYDAROV'),
    ).toMatchObject({
      amount: 100,
      result: 'approved',
      matchKind: 'partial',
      matchLevel: 'normal',
      matchScore: 53,
    });
  });

  it('approves a coupon whose deposit arrived before it was marked sent', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'normal' })
      .expect(200);
    const offerId = (
      await adm().post('/checkout/coupon-offers').send({ price: 6400, value: 7000 }).expect(201)
    ).body.offer.id as string;
    const order = (
      await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
    ).body.order;
    const early = await postText(sms(6400, '홍길동', 'CEARLY')).expect(200);
    expect(early.body.couponOrderId).toBeNull();
    expect(['unmatched', 'ambiguous']).toContain(early.body.result);
    await cl()
      .post(`/client/coupon-orders/${order.id}/sent`)
      .field('senderName', '홍길동')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    const transfers = (await adm().get('/checkout/transfers').expect(200)).body;
    expect(
      transfers.notChecked.couponOrders.find((o: { id: string }) => o.id === order.id),
    ).toMatchObject({ status: 'approved', autoApproved: true });
  });
});

/**
 * Decided 2026-12-24: Normal and Low allow 95% to 105%, so a transfer left waiting by an
 * earlier example can share the band. Examples that need one candidate clear the others first.
 */
async function clearPending(): Promise<void> {
  await asOwner({ organizationId: storeId, userId: owner.userId }, async (tx) => {
    await tx.clientPurchase.updateMany({
      where: { organizationId: storeId, status: 'pending_payment' },
      data: { status: 'cancelled' },
    });
    await tx.couponOrder.updateMany({
      where: { organizationId: storeId, status: 'pending_payment' },
      data: { status: 'cancelled' },
    });
  });
}

async function orderOnly(amount: number): Promise<string> {
  if (priceId) await adm().post(`/checkout/app-prices/${priceId}/end`).expect(200);
  priceId = (
    await adm().post('/checkout/app-prices').send({ productId: item, price: amount }).expect(201)
  ).body.id as string;
  await cl().post(`/client/stores/${storeId}/basket/lines`).send({ code: BARCODE }).expect(201);
  const pay = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body;
  return pay.purchase.id as string;
}

function markSent(id: string, sender: string) {
  return cl()
    .post(`/client/purchases/${id}/sent`)
    .field('senderName', sender)
    .attach('proof', PNG, 'transfer.png')
    .expect(200);
}

async function stock(): Promise<number> {
  const rows = (await adm().get('/market/stock').expect(200)).body.items;
  return rows.find((r: { productId: string }) => r.productId === item)?.onHand ?? 0;
}

describe('bank SMS rate limit', () => {
  let limited: INestApplication;

  beforeAll(async () => {
    limited = await createTestApp({ BANK_SMS_PER_MINUTE: '2' });
  });

  afterAll(async () => {
    await limited.close();
  });

  it('stops a third message in the same minute', async () => {
    const http = new Api(limited).http;
    const send = () =>
      http
        .post('/api/v1/bank-sms/00000000-0000-4000-8000-000000000099')
        .set('Content-Type', 'text/plain')
        .send('입금 1원')
        .query({ token: 'x' });
    expect((await send()).status).toBe(404);
    expect((await send()).status).toBe(404);
    const blocked = await send();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});
