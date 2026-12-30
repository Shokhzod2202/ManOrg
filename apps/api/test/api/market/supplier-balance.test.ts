/**
 * Decided 2026-12-29 (owner, issue 167): what a store owes carries over to the supplier that looks
 * after its page only when both confirm the same amount.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let manager: Session;
let seller: Session;
let stranger: Session;
let storeId: string;
let sellerId: string;
let strangerId: string;
let supplierId: string;
let accessId: string;
const store = () => api.as(admin, storeId);
const supplier = () => api.as(seller, sellerId);
const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
const mine = (rest = '') => `/market/custom-suppliers/${supplierId}/balance${rest}`;
const theirs = (rest = '') => `/market/shared-lists/${accessId}/balance${rest}`;
const finance = async () =>
  (await store().get(`/market/custom-suppliers/${supplierId}/finance`).expect(200)).body;
const pay = (amount: number, paidOn: string) =>
  store()
    .post(`/market/custom-suppliers/${supplierId}/payments`)
    .field('amount', String(amount))
    .field('paidOn', paidOn)
    .expect(201);
const told = async (who: Session, orgId: string, type: string) =>
  (
    await asOwner({ organizationId: orgId, userId: who.userId }, (tx) =>
      tx.notification.findMany({ where: { userId: who.userId, type } }),
    )
  ).map((n) => n.payload as Record<string, unknown>);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  storeId = await api.createOrganization(admin, 'Corner Halal', 'contractor');
  const m = await api.hireEmployee(storeId, admin, 'Store Manager');
  await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
    tx.membership.updateMany({ where: { userId: m.userId }, data: { manager: true } }),
  );
  manager = m;
  seller = await api.register('Seller Admin');
  sellerId = await api.createOrganization(seller, 'Global Service', 'distributor');
  stranger = await api.register('Other Admin');
  strangerId = await api.createOrganization(stranger, 'Other Trade', 'distributor');
  await asOwner({ organizationId: sellerId, userId: seller.userId }, (tx) =>
    tx.organization.update({ where: { id: sellerId }, data: { directoryListed: true } }),
  );
  supplierId = (await store().post('/market/custom-suppliers').send({ name: 'Global' }).expect(201))
    .body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('agreeing what is owed', () => {
  it('is possible only while the supplier looks after the page', async () => {
    expect((await store().get(mine()).expect(200)).body).toEqual({
      supplier: null,
      open: null,
      agreed: null,
      asOf: null,
      count: null,
    });
    const v = { asOf: day(-1), amount: 1000 };
    await store().post(mine()).send(v).expect(404);
    accessId = (
      await store()
        .post(`/market/custom-suppliers/${supplierId}/access`)
        .send({ organizationId: sellerId })
        .expect(201)
    ).body.access.id;
    await supplier().get(theirs()).expect(409);
    await store().post(mine()).send(v).expect(404);
    await supplier()
      .post(`/market/shared-lists/${accessId}/decide`)
      .send({ accept: true })
      .expect(200);
  });

  it('is for the admins of the two sides', async () => {
    const v = { asOf: day(-1), amount: 1000 };
    await api.as(manager, storeId).get(mine()).expect(403);
    await api.as(manager, storeId).post(mine()).send(v).expect(403);
    await api.as(stranger, strangerId).get(theirs()).expect(404);
    await api.as(stranger, strangerId).post(theirs()).send(v).expect(404);
    await store().get(theirs()).expect(403);
    await store()
      .post(mine())
      .send({ asOf: day(0), amount: 1 })
      .expect(400);
    await store()
      .post(mine())
      .send({ asOf: day(-1), amount: 1.5 })
      .expect(400);
  });

  it('starts from the store’s own number, and changes nothing until confirmed', async () => {
    const { version } = await finance();
    await store()
      .put(`/market/custom-suppliers/${supplierId}/finance/start`)
      .set('If-Match', String(version))
      .send({ startedOn: day(-10), openingBalance: 500000 })
      .expect(200);
    await pay(100000, day(-5));
    await pay(50000, day(0));
    const before = await finance();
    expect(before.owed).toBe(350000);
    // As of last night: today's payment is not in it.
    const now = (await store().get(mine()).expect(200)).body;
    expect(now).toMatchObject({
      supplier: { id: sellerId, name: 'Global Service' },
      asOf: day(-1),
      count: 400000,
      open: null,
    });
    const r = await store().post(mine()).send({ asOf: now.asOf, amount: now.count }).expect(201);
    expect(r.body.open).toMatchObject({ amount: 400000, mine: true });
    expect(await finance()).toEqual(before);
    expect(await told(seller, sellerId, 'payment.balance_proposed')).toMatchObject([
      { partnerName: 'Corner Halal', amount: 400000, asOf: day(-1), accessId },
    ]);
    const own = await store().post(mine('/confirm')).send({ id: r.body.open.id }).expect(409);
    expect(own.body.error.code).toBe('OWN_AMOUNT');
  });

  it('the supplier sees that amount only, and may answer with another', async () => {
    const seen = (await supplier().get(theirs()).expect(200)).body;
    expect(seen).toEqual({
      open: { id: expect.any(String), asOf: day(-1), amount: 400000, mine: false, decidedAt: null },
      agreed: null,
      asOf: day(-1),
    });
    await supplier()
      .post(theirs())
      .send({ asOf: day(-1), amount: 420000 })
      .expect(201);
    // The amount it replaced can no longer be confirmed.
    const late = await supplier().post(theirs('/confirm')).send({ id: seen.open.id }).expect(409);
    expect(late.body.error.code).toBe('AMOUNT_CHANGED');
    expect(await told(admin, storeId, 'payment.balance_proposed')).toMatchObject([
      { partnerName: 'Global Service', amount: 420000, customSupplierId: supplierId },
    ]);
    expect(await told(manager, storeId, 'payment.balance_proposed')).toEqual([]);
  });

  it('once both agree, the store’s record starts from that amount', async () => {
    const { open } = (await store().get(mine()).expect(200)).body;
    const r = await store().post(mine('/confirm')).send({ id: open.id }).expect(200);
    expect(r.body).toMatchObject({ open: null, agreed: { amount: 420000, mine: false } });
    await store().post(mine('/confirm')).send({ id: open.id }).expect(409);
    const f = await finance();
    // Today's payment still counts; the earlier one is in the agreed amount already.
    expect(f).toMatchObject({ startedOn: day(0), openingBalance: 420000, owed: 370000 });
    expect(f.entries).toHaveLength(2);
    expect((await supplier().get(theirs()).expect(200)).body.agreed).toMatchObject({
      amount: 420000,
      mine: true,
    });
    const log = await auditFor(supplierId, { organizationId: storeId, userId: admin.userId });
    expect(log.at(-1)).toMatchObject({
      action: 'custom_supplier.money_start',
      after: { openingBalance: 420000, agreedByBothSides: true },
    });
  });

  it('an amount the store already comes to changes nothing', async () => {
    const before = await finance();
    const { count, asOf } = (await store().get(mine()).expect(200)).body;
    expect(count).toBe(420000);
    const r = await store().post(mine()).send({ asOf, amount: count }).expect(201);
    await supplier().post(theirs('/confirm')).send({ id: r.body.open.id }).expect(200);
    expect(await finance()).toEqual(before);
  });

  it('is over when the access ends; the store keeps its record', async () => {
    const before = await finance();
    await store().post(`/market/custom-suppliers/${supplierId}/access/end`).expect(200);
    await supplier().get(theirs()).expect(404);
    expect((await store().get(mine()).expect(200)).body.supplier).toBeNull();
    expect(await finance()).toEqual(before);
  });
});
