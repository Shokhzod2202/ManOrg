/**
 * Decided 2026-12-24 (owner, decision 2): when a person approves a transfer whose bank deposit
 * name did not match the client, the store remembers that name for the client; the next deposit
 * from it matches on its own. An admin can forget a name. Apart from bank-sms.test.ts so the
 * webhook's rate limit (60 a minute) does not count both files.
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

describe('remembered bank names', () => {
  it('turns auto-confirm on', async () => {
    secret = (await adm().post('/checkout/bank-sms/regenerate').expect(201)).body.settings
      .secret as string;
  });

  it('remembers the bank name a person approved, matches it next time, and can forget it', async () => {
    await clearPending();
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'normal' })
      .expect(200);
    const first = await buy('Kim Jisoo', 41234);
    const waiting = await postText(sms(41234, 'LEE BANKNAME', 'KNOWN1')).expect(200);
    expect(waiting.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    await adm()
      .post(`/checkout/purchases/${first}/review`)
      .send({ decision: 'approve' })
      .expect(200);
    const rows = await auditFor(first, { organizationId: storeId, userId: owner.userId });
    expect(rows.find((r) => r.action === 'client_purchase.approve')?.after).toMatchObject({
      rememberedBankName: 'LEE BANKNAME',
    });
    const detail = (await adm().get(`/checkout/clients/${client.userId}`).expect(200)).body;
    const saved = detail.bankNames.find((b: { name: string }) => b.name === 'LEE BANKNAME');
    expect(saved).toMatchObject({ createdBy: 'Store Owner' });

    // The next deposit from that account matches on its own.
    const next = await buy('Kim Jisoo', 42345);
    const auto = await postText(sms(42345, 'LEE BANKNAME', 'KNOWN2')).expect(200);
    expect(auto.body).toMatchObject({
      result: 'approved',
      purchaseId: next,
      matchKind: 'exact',
      matchScore: 100,
    });
    const autoRows = await auditFor(next, { organizationId: storeId, userId: owner.userId });
    expect(
      autoRows.find((r) => r.action === 'client_purchase.sms_auto_approve')?.after,
    ).toMatchObject({ knownName: true });

    // Only admins forget; other stores cannot see it.
    await emp()
      .post(`/checkout/clients/${client.userId}/bank-names/${saved.id}/forget`)
      .expect(403);
    await api
      .as(owner, otherId)
      .post(`/checkout/clients/${client.userId}/bank-names/${saved.id}/forget`)
      .expect(404);
    await adm()
      .post(`/checkout/clients/${client.userId}/bank-names/${saved.id}/forget`)
      .expect(200);
    const again = await adm()
      .post(`/checkout/clients/${client.userId}/bank-names/${saved.id}/forget`)
      .expect(409);
    expect(again.body.error.code).toBe('ALREADY_FORGOTTEN');
    await adm().post(`/checkout/clients/${client.userId}/bank-names/not-a-uuid/forget`).expect(400);
    const forgotAudit = await auditFor(saved.id, { organizationId: storeId, userId: owner.userId });
    expect(forgotAudit.some((r) => r.action === 'client_bank_name.forget')).toBe(true);
    const after = (await adm().get(`/checkout/clients/${client.userId}`).expect(200)).body;
    expect(after.bankNames.some((b: { name: string }) => b.name === 'LEE BANKNAME')).toBe(false);
    const third = await buy('Kim Jisoo', 43456);
    const back = await postText(sms(43456, 'LEE BANKNAME', 'KNOWN3')).expect(200);
    expect(back.body).toMatchObject({ result: 'ambiguous', purchaseId: null });
    expect(third).toBeTruthy();
  });

  it('does not remember a deposit name that already matches the client', async () => {
    await clearPending();
    // Two transfers with the same name and amount: the deposit is for a person.
    const one = await buy('Kim Jisoo', 45678);
    await buy('Kim Jisoo', 45678);
    const both = await postText(sms(45678, 'KIM JISOO', 'KNOWN4')).expect(200);
    expect(both.body.result).toBe('ambiguous');
    await adm().post(`/checkout/purchases/${one}/review`).send({ decision: 'approve' }).expect(200);
    const rows = await auditFor(one, { organizationId: storeId, userId: owner.userId });
    const after = rows.find((r) => r.action === 'client_purchase.approve')?.after;
    expect(after).toHaveProperty('bankSmsMessageId');
    expect(after).not.toHaveProperty('rememberedBankName');
  });
});
