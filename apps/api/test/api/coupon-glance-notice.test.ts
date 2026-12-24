/**
 * Decided 2026-12-24 (owner, checkout plan PR 4): a coupon a bank SMS confirms without a clean
 * match (the depositor name differs or only partly matches, or the amount differs) tells the
 * admins to glance at it. A clean match tells nobody. Employees are not told: coupons are money.
 * Apart from bank-sms.test.ts so the webhook's rate limit (60 a minute) does not count both files.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, PNG, type Session } from '../helpers/app';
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

const BARCODE = '8801234500600';
const adm = () => api.as(owner, storeId);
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
  const email = 'shopper.coupon.glance@client.test';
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

async function coupon(sender: string, price: number): Promise<string> {
  const offerId = (
    await adm()
      .post('/checkout/coupon-offers')
      .send({ price, value: price + 1000 })
      .expect(201)
  ).body.offer.id as string;
  const order = (
    await cl().post(`/client/stores/${storeId}/coupon-orders`).send({ offerId }).expect(201)
  ).body.order;
  await cl()
    .post(`/client/coupon-orders/${order.id}/sent`)
    .field('senderName', sender)
    .attach('proof', PNG, 'transfer.png')
    .expect(200);
  return order.id as string;
}

/** Glance notices about one coupon, in every inbox. */
async function told(couponOrderId: string) {
  const rows = await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
    tx.notification.findMany({
      where: { organizationId: storeId, type: 'checkout.coupon_glance' },
    }),
  );
  return rows.filter(
    (n) => (n.payload as { couponOrderId?: string }).couponOrderId === couponOrderId,
  );
}

describe('coupon glance notice', () => {
  it('turns auto-confirm on', async () => {
    secret = (await adm().post('/checkout/bank-sms/regenerate').expect(201)).body.settings
      .secret as string;
    await adm()
      .put('/checkout/bank-sms')
      .send({ bank: 'kb', enabled: true, nameLevel: 'low' })
      .expect(200);
  });

  it('tells nobody when the name and the amount match', async () => {
    await clearPending();
    const id = await coupon('홍길동', 7100);
    expect((await postText(sms(7100, '홍길동', 'CLEAN')).expect(200)).body).toMatchObject({
      result: 'approved',
      couponOrderId: id,
    });
    expect(await told(id)).toEqual([]);
  });

  it('tells the admins, not employees, when the depositor name differs', async () => {
    await clearPending();
    const id = await coupon('Dilnoza', 7300);
    expect((await postText(sms(7300, '박철수', 'NAME')).expect(200)).body).toMatchObject({
      result: 'approved',
      couponOrderId: id,
      matchKind: 'name_mismatch',
    });
    const rows = await told(id);
    expect(rows.map((n) => n.userId)).toEqual([owner.userId]);
    expect(rows[0]?.payload).toMatchObject({
      couponOrderId: id,
      amount: 7300,
      paid: 7300,
      sender: 'Dilnoza',
      depositor: '박철수',
      reasons: ['name'],
      amountDiffers: false,
    });
    expect(rows.some((n) => n.userId === staff.userId)).toBe(false);
    // It is still on the To glance at list, where the admin acts on it.
    const glance = (
      await adm().get('/checkout/coupon-orders').query({ filter: 'to_glance' }).expect(200)
    ).body;
    expect(glance.items.map((o: { id: string }) => o.id)).toContain(id);
  });

  it('tells the admins when the deposit is not the exact price', async () => {
    await clearPending();
    const id = await coupon('홍길동', 9000);
    expect((await postText(sms(8700, '홍길동', 'AMOUNT')).expect(200)).body).toMatchObject({
      result: 'approved',
      couponOrderId: id,
      amountDiffers: true,
    });
    const rows = await told(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload).toMatchObject({
      amount: 9000,
      paid: 8700,
      reasons: ['amount'],
      amountDiffers: true,
    });
  });

  it('never tells another organization', async () => {
    const other = await asOwner({ organizationId: otherId, userId: owner.userId }, (tx) =>
      tx.notification.findMany({
        where: { organizationId: otherId, type: 'checkout.coupon_glance' },
      }),
    );
    expect(other).toEqual([]);
  });
});
