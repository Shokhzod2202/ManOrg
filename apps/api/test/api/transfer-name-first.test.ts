/**
 * Decided 2026-12-16 (owner): with bank SMS auto-confirm on, a client marks a transfer sent with
 * only the sender name. If the SMS does not confirm it, they correct the name (deposits already
 * received are matched again) or add a screenshot for a manual check, get a waiting pass that lets
 * them leave, and the store is told. With SMS confirm off, the screenshot stays required.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, PNG, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let storeId: string;
let client: Session;
let stranger: Session;
let item: string;
let secret = '';
let priceId: string | null = null;

const BARCODE = '8801234500777';
const adm = () => api.as(owner, storeId);
const emp = () => api.as(staff, storeId);
const cl = () => api.as(client);

const sms = (amount: number, name: string, mark: string) =>
  `[KB]12/16 14:23\n${name}\n입금 ${amount.toLocaleString('en-US')}\n잔액 ${mark}`;

const postText = (text: string) =>
  api.http
    .post(`/api/v1/bank-sms/${storeId}`)
    .query({ token: secret })
    .set('Content-Type', 'text/plain')
    .send(text);

/** A purchase waiting for a transfer of `amount` won. */
async function order(amount: number): Promise<string> {
  if (priceId) await adm().post(`/checkout/app-prices/${priceId}/end`).expect(200);
  priceId = (
    await adm().post('/checkout/app-prices').send({ productId: item, price: amount }).expect(201)
  ).body.id as string;
  await cl().post(`/client/stores/${storeId}/basket/lines`).send({ code: BARCODE }).expect(201);
  const pay = (await cl().post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)).body;
  expect(pay.purchase.transferAmount).toBe(amount);
  return pay.purchase.id as string;
}

const read = async (id: string) =>
  (await cl().get(`/client/purchases/${id}`).expect(200)).body.purchase;

async function signUp(name: string, email: string, phone: string): Promise<Session> {
  const res = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name, email, password: 'Password123!', phone })
    .expect(201);
  return {
    userId: res.body.user.id,
    email,
    name,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
  };
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Shohona Owner');
  storeId = await api.createOrganization(owner, 'Shohona Halal Mart', 'contractor');
  staff = await api.hireEmployee(storeId, owner, 'Cashier');
  const imageKey = (
    await adm().post('/market/product-images').attach('file', PNG, 'p.png').expect(201)
  ).body.imageKey as string;
  item = (
    await adm()
      .post('/market/products')
      .send({ name: 'Lepyoshka', anchorPrice: 100000, barcodes: [{ barcode: BARCODE }], imageKey })
      .expect(201)
  ).body.id as string;
  await adm()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: item, quantity: 50 }] })
    .expect(200);
  await adm()
    .put('/checkout/settings')
    .send({
      bankName: '농협',
      accountNumber: '3561-47-518150-3',
      accountHolder: 'KHOSHIMOVA',
      autoApproveTransfers: false,
      autoApproveCoupons: false,
      // These tests scan from anywhere; the in-store rule has its own tests.
      scanAnywhere: true,
    })
    .expect(200);
  client = await signUp('Shokhzod', 'shokhzod.name.first@client.test', '010-1212-3434');
  stranger = await signUp('Other', 'other.name.first@client.test', '010-5656-7878');
  const link = (await adm().post('/checkout/link').expect(201)).body.link.token as string;
  await cl().post(`/client/join/${storeId}/${link}`).send({}).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('name-first bank transfers', () => {
  it('still needs a screenshot when the store does not confirm by bank SMS', async () => {
    const id = await order(7000);
    expect((await read(id)).bank).toMatchObject({ smsConfirms: false });
    const res = await cl()
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', 'Shokhzod Khaydarov')
      .expect(400);
    expect(res.body.error.fields).toHaveProperty('proof');
    await cl().post(`/client/purchases/${id}/cancel`).expect(200);
  });

  it('takes the name alone with SMS confirm on, and the SMS confirms it', async () => {
    secret = (await adm().post('/checkout/bank-sms/regenerate').expect(201)).body.settings
      .secret as string;
    await adm().put('/checkout/bank-sms').send({ bank: 'kb', enabled: true }).expect(200);
    const id = await order(7000);
    expect((await read(id)).bank).toMatchObject({ smsConfirms: true });
    // The name is still required.
    await cl().post(`/client/purchases/${id}/sent`).field('senderName', '  ').expect(400);
    const sent = await cl()
      .post(`/client/purchases/${id}/sent`)
      .field('senderName', '홍길동')
      .expect(200);
    expect(sent.body.purchase).toMatchObject({
      status: 'pending_payment',
      senderName: '홍길동',
      proof: null,
      manualCheckAt: null,
    });
    await postText(sms(7000, '홍길동', 'A1')).expect(200);
    expect((await read(id)).status).toBe('paid');
    await cl().post(`/client/purchases/${id}/pass`).expect(200);
  });

  it('matches again when the client corrects the name, and audits it', async () => {
    const id = await order(7100);
    await cl().post(`/client/purchases/${id}/sent`).field('senderName', 'Wrong Name').expect(200);
    await postText(sms(7100, '김철수', 'B1')).expect(200);
    expect((await read(id)).status).toBe('pending_payment');
    // Another client cannot touch it.
    await api
      .as(stranger)
      .post(`/client/purchases/${id}/sender-name`)
      .send({ senderName: '김철수' })
      .expect(404);
    await cl().post(`/client/purchases/${id}/sender-name`).send({ senderName: '' }).expect(400);
    const fixed = await cl()
      .post(`/client/purchases/${id}/sender-name`)
      .send({ senderName: '김철수' })
      .expect(200);
    expect(fixed.body.purchase).toMatchObject({ status: 'paid', senderName: '김철수' });
    const audit = await auditFor(id, { organizationId: storeId, userId: owner.userId });
    expect(audit.find((a) => a.action === 'client_purchase.sender_name')).toMatchObject({
      before: { senderName: 'Wrong Name' },
      after: { senderName: '김철수' },
    });
  });

  it('asks for a manual check with a screenshot, tells the store, and gives a waiting pass', async () => {
    const id = await order(7200);
    // No waiting pass before a manual check.
    await cl()
      .post(`/client/purchases/${id}/manual-check`)
      .attach('proof', PNG, 't.png')
      .expect(409);
    await cl().post(`/client/purchases/${id}/sent`).field('senderName', 'Nobody').expect(200);
    const early = await cl().post(`/client/purchases/${id}/pass`).expect(409);
    expect(early.body.error.code).toBe('NOT_PAID');
    await cl()
      .post(`/client/purchases/${id}/sender-name`)
      .send({ senderName: 'Still Nobody' })
      .expect(200);
    await cl().post(`/client/purchases/${id}/manual-check`).expect(400);
    await api
      .as(stranger)
      .post(`/client/purchases/${id}/manual-check`)
      .attach('proof', PNG, 't.png')
      .expect(404);
    const asked = await cl()
      .post(`/client/purchases/${id}/manual-check`)
      .attach('proof', PNG, 't.png')
      .expect(200);
    expect(asked.body.purchase.status).toBe('pending_payment');
    expect(asked.body.purchase.manualCheckAt).not.toBeNull();
    expect(asked.body.purchase.proof).not.toBeNull();
    // Once only, and the name is fixed from now on.
    await cl()
      .post(`/client/purchases/${id}/manual-check`)
      .attach('proof', PNG, 't.png')
      .expect(409);
    await cl()
      .post(`/client/purchases/${id}/sender-name`)
      .send({ senderName: 'Again' })
      .expect(409);
    const notices = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.notification.findMany({ where: { organizationId: storeId, type: 'checkout.transfer' } }),
    );
    const manual = notices.filter(
      (n) => (n.payload as { purchaseId?: string; manualCheck?: boolean }).purchaseId === id,
    );
    expect(manual.length).toBeGreaterThan(0);
    expect(manual.every((n) => (n.payload as { manualCheck?: boolean }).manualCheck)).toBe(true);
    const audit = await auditFor(id, { organizationId: storeId, userId: owner.userId });
    expect(audit.some((a) => a.action === 'client_purchase.manual_check')).toBe(true);

    // The waiting pass lets the client leave; the purchase still waits for the store.
    const pass = (await cl().post(`/client/purchases/${id}/pass`).expect(200)).body.code as string;
    const check = await emp().post('/checkout/passes/check').send({ code: pass }).expect(200);
    expect(check.body).toMatchObject({ valid: true, waiting: true, reason: null });
    expect(check.body.purchase).toMatchObject({ transferAmount: 7200, senderName: 'Still Nobody' });
    expect((await read(id)).status).toBe('pending_payment');
    const again = await emp().post('/checkout/passes/check').send({ code: pass }).expect(200);
    expect(again.body).toMatchObject({ valid: false, reason: 'used' });

    // The store approves later: paid and, since they already left, checked.
    await adm().post(`/checkout/purchases/${id}/review`).send({ decision: 'approve' }).expect(200);
    const done = await read(id);
    expect(done.status).toBe('checked');
    expect(done.checkedAt).not.toBeNull();
  });

  it('keeps a paid pass working as before (not waiting)', async () => {
    const id = await order(7300);
    await cl().post(`/client/purchases/${id}/sent`).field('senderName', '이영희').expect(200);
    await postText(sms(7300, '이영희', 'C1')).expect(200);
    const pass = (await cl().post(`/client/purchases/${id}/pass`).expect(200)).body.code as string;
    const check = await emp().post('/checkout/passes/check').send({ code: pass }).expect(200);
    expect(check.body).toMatchObject({ valid: true, waiting: false });
    expect((await read(id)).status).toBe('checked');
  });
});
