/**
 * Decided 2026-12-29 (owner, native apps plan): a person deletes their own account. An only owner
 * hands over first, unfinished payments and money left at stores are never lost silently, what
 * identifies the person is erased, and the organizations keep their records.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

const PASSWORD = 'Password123!';
let app: INestApplication;
let api: Api;
let owner: Session;
let worker: Session & { membershipId: string };
let client: Session;
let other: Session;
let storeId: string;

async function signUp(name: string, phone: string, email = ''): Promise<Session> {
  const res = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name, email, password: PASSWORD, phone })
    .expect(201);
  return {
    userId: res.body.user.id,
    email,
    name,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
  };
}

const inStore = <T>(userId: string, fn: Parameters<typeof asOwner<T>>[1]) =>
  asOwner({ organizationId: storeId, userId }, fn);

const connect = (userId: string) =>
  inStore(userId, (tx) =>
    tx.storeClient.create({ data: { organizationId: storeId, userId, source: 'link' } }),
  );

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Shop Owner');
  storeId = await api.createOrganization(owner, 'Leaving Mart', 'contractor');
  worker = await api.hireEmployee(storeId, owner, 'Shop Worker');
  client = await signUp('Dilnoza', '010-1234-5678', 'dilnoza@client.test');
  other = await signUp('Bekzod', '010-9876-5432');
  await connect(client.userId);
  await connect(other.userId);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('deleting my own account', () => {
  it('needs a sign-in, and the right password', async () => {
    await api.http.get('/api/v1/me/deletion').expect(401);
    await api.http.post('/api/v1/me/delete').send({ password: PASSWORD }).expect(401);
    const none = await api.as(worker).post('/me/delete').send({}).expect(400);
    expect(none.body.error.fields.password).toEqual(['Enter your password.']);
    const wrong = await api.as(worker).post('/me/delete').send({ password: 'nope' }).expect(400);
    expect(wrong.body.error.fields.password).toEqual(['Your password is incorrect.']);
    await api.as(worker).post('/me/delete').send({ password: PASSWORD, userId: 'x' }).expect(400);
  });

  it('stops the only owner until someone else owns the organization', async () => {
    const check = await api.as(owner).get('/me/deletion').expect(200);
    expect(check.body.ownedAlone).toEqual([{ id: storeId, name: 'Leaving Mart' }]);
    const res = await api.as(owner).post('/me/delete').send({ password: PASSWORD }).expect(409);
    expect(res.body.error.code).toBe('LAST_OWNER');
    await api.as(owner).get('/me').expect(200);
  });

  it('never loses money silently: unfinished payments stop it, a balance needs a yes', async () => {
    const purchase = await inStore(client.userId, (tx) =>
      tx.clientPurchase.create({
        data: {
          organizationId: storeId,
          userId: client.userId,
          status: 'pending_payment',
          total: 5000,
          transferAmount: 5000,
          orderedAt: new Date(),
        },
      }),
    );
    await inStore(client.userId, (tx) =>
      tx.couponLedger.create({
        data: {
          organizationId: storeId,
          userId: client.userId,
          amount: 12_500,
          kind: 'top_up',
          actorId: owner.userId,
        },
      }),
    );
    const check = await api.as(client).get('/me/deletion').expect(200);
    expect(check.body).toMatchObject({
      hasPassword: true,
      ownedAlone: [],
      unfinished: 1,
      balances: [{ storeId, storeName: 'Leaving Mart', coupons: 12_500, points: 0 }],
    });
    const yes = { password: PASSWORD, giveUpBalance: true };
    const busy = await api.as(client).post('/me/delete').send(yes).expect(409);
    expect(busy.body.error.code).toBe('UNFINISHED_PAYMENTS');
    await inStore(client.userId, (tx) =>
      tx.clientPurchase.update({ where: { id: purchase.id }, data: { status: 'paid' } }),
    );
    const left = await api.as(client).post('/me/delete').send({ password: PASSWORD }).expect(409);
    expect(left.body.error.code).toBe('BALANCE_LEFT');
    await api.as(client).get('/client/me').expect(200);
  });

  it('erases who the client is, ends every session and frees the number and email', async () => {
    await api
      .as(client)
      .post('/me/devices')
      .send({ token: 'ExponentPushToken[leaving-1]', platform: 'ios' })
      .expect(204);
    await api
      .as(client)
      .post('/me/delete')
      .send({ password: PASSWORD, giveUpBalance: true })
      .expect(200, { deleted: true });

    // The access token still in the phone's memory opens nothing any more.
    await api.as(client).get('/me').expect(401);
    await api.as(client).get('/client/me').expect(403);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: client.refreshToken })
      .expect(401);
    await api.http
      .post('/api/v1/client/auth/sign-in')
      .send({ phone: '010-1234-5678', password: PASSWORD })
      .expect(401);
    const me = { organizationId: null, userId: client.userId };
    const kept = await asOwner(me, async (tx) => ({
      user: await tx.user.findUniqueOrThrow({ where: { id: client.userId } }),
      devices: await tx.deviceToken.count({ where: { userId: client.userId } }),
    }));
    expect(kept.user).toMatchObject({
      name: 'Deleted account',
      email: null,
      passwordHash: null,
      deletedAt: expect.any(Date),
    });
    expect(kept.devices).toBe(0);

    // The store keeps the purchase and the client's row, without the name and number.
    const list = await api.as(owner, storeId).get('/checkout/clients').expect(200);
    const row = list.body.clients.find((c: { userId: string }) => c.userId === client.userId);
    expect(row).toMatchObject({ name: 'Deleted account', phone: null, left: true, purchases: 1 });
    const audit = await auditFor(client.userId, me);
    const entry = audit.find((a) => a.action === 'user.delete');
    expect(entry?.after).toMatchObject({
      balancesGivenUp: [{ storeId, coupons: 12_500, points: 0 }],
    });
    expect(JSON.stringify(entry)).not.toContain('Dilnoza');

    // The same person may start again.
    const again = await signUp('Dilnoza', '010-1234-5678', 'dilnoza@client.test');
    expect(again.userId).not.toBe(client.userId);
    // Nobody else's account changed.
    await api.as(other).get('/client/me').expect(200);
  });

  it('ends an employee’s membership; the organization keeps the name in its records', async () => {
    const check = await api.as(worker).get('/me/deletion').expect(200);
    expect(check.body).toMatchObject({ leaving: [{ id: storeId }], balances: [], unfinished: 0 });
    await api.as(worker).post('/me/delete').send({ password: PASSWORD }).expect(200);
    const m = await inStore(owner.userId, (tx) =>
      tx.membership.findUniqueOrThrow({ where: { id: worker.membershipId } }),
    );
    expect(m).toMatchObject({ status: 'removed', displayName: 'Shop Worker' });
    const audit = await auditFor(worker.membershipId, {
      organizationId: storeId,
      userId: owner.userId,
    });
    expect(audit.map((a) => a.action)).toContain('membership.account_deleted');
    // The organization answers its owner and is closed to the person who left.
    await api.as(owner, storeId).get('/checkout/clients').expect(200);
    await api.as(worker, storeId).get('/checkout/clients').expect(404);
  });
});
