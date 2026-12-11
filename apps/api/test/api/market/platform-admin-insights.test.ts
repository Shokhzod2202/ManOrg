/**
 * Decided 2026-12-11 (owner): the system admin console shows platform statistics, each
 * organization's activity, sales, connections and smart defaults, and clients with their stores
 * and purchases. Support restores deleted organizations and gives an account access after
 * checking who they are. Everything is logged; organizations see support's changes in their audit.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, ownerDb, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let owner: Session;
let lost: Session;
let stranger: Session;
let client: Session;
let storeId: string;
let otherId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Platform Admin');
  owner = await api.register('Store Owner');
  lost = await api.register('Lost Access');
  stranger = await api.register('Stranger');
  storeId = await api.createOrganization(owner, 'Insight Mart', 'contractor');
  otherId = await api.createOrganization(stranger, 'Other Mart', 'contractor');
  await ownerDb().$executeRaw`INSERT INTO platform_admins (user_id) VALUES (${admin.userId}::uuid)`;
  const res = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({
      name: 'Dilnoza',
      email: 'dilnoza@client.test',
      password: 'Password123!',
      phone: '010-2222-3333',
    })
    .expect(201);
  client = { ...lost, userId: res.body.user.id, name: 'Dilnoza', email: 'dilnoza@client.test' };
  await asOwner({ organizationId: storeId, userId: owner.userId }, async (tx) => {
    await tx.storeClient.create({ data: { organizationId: storeId, userId: client.userId } });
    await tx.clientPurchase.create({
      data: {
        organizationId: storeId,
        userId: client.userId,
        status: 'paid',
        total: 12_000,
        itemCount: 3,
        paidAt: new Date(),
      },
    });
    await tx.userHabit.create({
      data: {
        organizationId: storeId,
        userId: owner.userId,
        key: 'report.range',
        lastValue: 'week',
        uses: 4,
      },
    });
  });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('who can see the statistics', () => {
  it('is 404 for anyone who is not a system admin, 401 without a token', async () => {
    await api.as(owner).get('/platform-admin/stats').expect(404);
    await api.as(owner).get(`/platform-admin/organizations/${storeId}/insights`).expect(404);
    await api.as(owner).get('/platform-admin/clients').expect(404);
    await api.as(owner).post(`/platform-admin/organizations/${storeId}/restore`).expect(404);
    await api.http.get('/api/v1/platform-admin/stats').expect(401);
  });
});

describe('statistics', () => {
  it('counts the whole platform with 12 weeks of sign-ups and 30 days of trade', async () => {
    const res = await api.as(admin).get('/platform-admin/stats').expect(200);
    expect(res.body.organizations).toEqual({ provider: 0, contractor: 2, distributor: 0 });
    expect(res.body).toMatchObject({ clients: 1, deleted: 0, suspended: 0 });
    expect(res.body.purchases30d).toEqual({ count: 1, amount: 12_000 });
    expect(res.body.signUps).toHaveLength(12);
    expect(res.body.signUps.at(-1).contractor).toBe(2);
    expect(res.body.salesByDay).toHaveLength(30);
    expect(res.body.purchasesByDay.at(-1).value).toBe(12_000);
  });

  it('shows one organization’s traffic, sales, clients and smart defaults, and logs the look', async () => {
    const res = await api.as(admin).get(`/platform-admin/organizations/${storeId}/insights`);
    expect(res.status).toBe(200);
    expect(res.body.traffic.actionsByDay).toHaveLength(30);
    expect(res.body.traffic.activeUsers30d).toBeGreaterThanOrEqual(1);
    expect(res.body.clients).toEqual({ count: 1, purchases30d: 1, purchasesAmount30d: 12_000 });
    expect(res.body.smartDefaults).toEqual([
      expect.objectContaining({ key: 'report.range', people: 1, uses: 4 }),
    ]);
    const log = await api.as(admin).get(`/platform-admin/access-log?organization_id=${storeId}`);
    expect(log.body.items.map((l: { action: string }) => l.action)).toContain(
      'organization.insights',
    );
    await api
      .as(admin)
      .get('/platform-admin/organizations/00000000-0000-4000-8000-000000000000/insights')
      .expect(404);
  });

  it('lists clients with their stores and purchases, and searches them', async () => {
    const list = await api.as(admin).get('/platform-admin/clients').expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ name: 'Dilnoza', stores: 1, purchases: 1, spent: 12_000 }),
    ]);
    const none = await api.as(admin).get('/platform-admin/clients?q=nobody').expect(200);
    expect(none.body.items).toEqual([]);
    const byPhone = await api.as(admin).get('/platform-admin/clients?q=22223333').expect(200);
    expect(byPhone.body.items).toHaveLength(1);
    const one = await api.as(admin).get(`/platform-admin/clients/${client.userId}`).expect(200);
    expect(one.body.stores).toEqual([
      expect.objectContaining({
        organization: { id: storeId, name: 'Insight Mart' },
        purchases: 1,
        spent: 12_000,
      }),
    ]);
    expect(one.body.purchases[0]).toMatchObject({ status: 'paid', total: 12_000, items: 3 });
    await api.as(admin).get(`/platform-admin/clients/${owner.userId}`).expect(404);
  });
});

describe('support actions', () => {
  it('filters organizations by state and restores a deleted one at any time, with a reason', async () => {
    await api
      .as(stranger, otherId)
      .post(`/organizations/${otherId}/delete`)
      .send({ password: 'Password123!' })
      .expect(200);
    const deleted = await api.as(admin).get('/platform-admin/organizations?status=deleted');
    expect(deleted.body.items.map((o: { id: string }) => o.id)).toEqual([otherId]);
    const active = await api.as(admin).get('/platform-admin/organizations?status=active');
    expect(active.body.items.map((o: { id: string }) => o.id)).toEqual([storeId]);
    await api.as(admin).get('/platform-admin/organizations?status=gone').expect(400);

    await api
      .as(admin)
      .post(`/platform-admin/organizations/${otherId}/restore`)
      .send({})
      .expect(400);
    await api
      .as(admin)
      .post(`/platform-admin/organizations/${otherId}/restore`)
      .send({ reason: 'Owner asked by phone' })
      .expect(200);
    await api
      .as(admin)
      .post(`/platform-admin/organizations/${otherId}/restore`)
      .send({ reason: 'again' })
      .expect(409);
    await api.as(stranger, otherId).get('/me').expect(200);
    const audit = await auditFor(otherId, { organizationId: otherId, userId: stranger.userId });
    expect(audit.map((a) => a.action)).toContain('organization.restore');
  });

  it('gives an account access as admin after checking who they are, then makes them owner', async () => {
    await api
      .as(admin)
      .post(`/platform-admin/organizations/${storeId}/access`)
      .send({ userId: lost.userId, role: 'admin' })
      .expect(400);
    const res = await api
      .as(admin)
      .post(`/platform-admin/organizations/${storeId}/access`)
      .send({ userId: lost.userId, role: 'admin', reason: 'Checked ID card and old receipts' })
      .expect(200);
    expect(res.body).toMatchObject({ role: 'admin', status: 'active' });
    const me = await api.as(lost).get('/me').expect(200);
    expect(
      me.body.memberships.find(
        (m: { organization: { id: string } }) => m.organization.id === storeId,
      ),
    ).toMatchObject({ role: 'admin', status: 'active' });
    // Again as employee: the same membership changes role, no second one.
    const again = await api
      .as(admin)
      .post(`/platform-admin/organizations/${storeId}/access`)
      .send({ userId: lost.userId, role: 'employee', reason: 'Role fix' })
      .expect(200);
    expect(again.body.membershipId).toBe(res.body.membershipId);
    await api
      .as(admin)
      .post(`/platform-admin/organizations/${storeId}/owner`)
      .send({ userId: lost.userId })
      .expect(200);
    const audit = await auditFor(res.body.membershipId, {
      organizationId: storeId,
      userId: owner.userId,
    });
    expect(audit.map((a) => a.action)).toContain('membership.support_access');
    await api
      .as(admin)
      .post(`/platform-admin/organizations/${storeId}/access`)
      .send({
        userId: '00000000-0000-4000-8000-000000000000',
        role: 'employee',
        reason: 'x',
      })
      .expect(400);
  });
});
