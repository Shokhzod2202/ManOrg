/**
 * Store platform M5: AI keys limited to areas and with an end date; the system admin's plans,
 * subscriptions, suspension and account support; announcements and ads with consent.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isNight } from '../../../src/announcements/announcements.service';
import { JobsService } from '../../../src/jobs/jobs.service';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, ownerDb, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let sysAdmin: Session;
let owner: Session;
let manager: Session;
let storeId: string;
let distId: string;
let distOwner: Session;
const store = () => api.as(owner, storeId);
const bearer = (key: string) => ({ Authorization: `Bearer ${key}`, 'X-Organization-Id': storeId });

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  sysAdmin = await api.register('System Admin');
  owner = await api.register('Store Owner');
  distOwner = await api.register('Dist Owner');
  storeId = await api.createOrganization(owner, 'Mart', 'contractor');
  distId = await api.createOrganization(distOwner, 'Wholesale', 'distributor');
  manager = await api.hireEmployee(storeId, owner, 'Manager');
  await ownerDb()
    .$executeRaw`INSERT INTO platform_admins (user_id) VALUES (${sysAdmin.userId}::uuid)`;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('AI keys limited to areas (M5)', () => {
  it('a key for inventory only works on inventory', async () => {
    const res = await store()
      .post('/agent-keys')
      .send({ name: 'My AI', access: 'write', scopes: ['inventory'], expiresInDays: 30 })
      .expect(201);
    expect(res.body).toMatchObject({ scopes: ['inventory'] });
    expect(res.body.expiresAt).not.toBeNull();
    const key = res.body.key as string;
    await api.http.get('/api/v1/market/stock').set(bearer(key)).expect(200);
    const refused = await api.http.get('/api/v1/market/products').set(bearer(key)).expect(403);
    expect(refused.body.error.code).toBe('AGENT_SCOPE');
  });

  it('a key stops working after its end date', async () => {
    const res = await store()
      .post('/agent-keys')
      .send({ name: 'Old AI', access: 'read' })
      .expect(201);
    await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.agentKey.update({
        where: { id: res.body.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    await api.http.get('/api/v1/market/stock').set(bearer(res.body.key)).expect(401);
  });

  it('a key with no scopes keeps working everywhere its access allows', async () => {
    const res = await store().post('/agent-keys').send({ name: 'Any', access: 'read' }).expect(201);
    await api.http.get('/api/v1/market/products').set(bearer(res.body.key)).expect(200);
  });
});

describe('plans, subscriptions and suspension (M5)', () => {
  const admin = () => api.as(sysAdmin);

  it('an organization starts on the free beta', async () => {
    const res = await store().get('/market/subscription').expect(200);
    expect(res.body).toMatchObject({ plan: { code: 'beta' }, status: 'trial' });
  });

  it('the system admin makes a plan and moves an organization onto it, audited in the org', async () => {
    await admin()
      .put('/platform-admin/plans/pro')
      .send({ name: 'Pro', priceMonthly: 49000, features: ['Inventory', 'Price tiers'] })
      .expect(200);
    const plans = await admin().get('/platform-admin/plans').expect(200);
    expect(plans.body.items.map((p: { code: string }) => p.code)).toEqual(['beta', 'pro']);
    await admin()
      .put(`/platform-admin/organizations/${storeId}/subscription`)
      .send({ planCode: 'pro', status: 'active' })
      .expect(200);
    const mine = await store().get('/market/subscription').expect(200);
    expect(mine.body).toMatchObject({
      plan: { code: 'pro', priceMonthly: 49000 },
      status: 'active',
    });
    const audit = await auditFor(storeId, { organizationId: storeId, userId: owner.userId });
    expect(audit.map((a) => a.action)).toContain('subscription.set');
    const detail = await admin().get(`/platform-admin/organizations/${storeId}`).expect(200);
    expect(detail.body.subscription).toMatchObject({ plan: { code: 'pro' }, status: 'active' });
  });

  it('a suspended organization is closed to its members until resumed', async () => {
    await admin()
      .post(`/platform-admin/organizations/${distId}/suspension`)
      .send({ suspended: true, reason: 'Unpaid' })
      .expect(200);
    const res = await api.as(distOwner, distId).get('/market/products').expect(403);
    expect(res.body.error.code).toBe('ORGANIZATION_SUSPENDED');
    await admin()
      .post(`/platform-admin/organizations/${distId}/suspension`)
      .send({ suspended: false, reason: 'Paid' })
      .expect(200);
    await api.as(distOwner, distId).get('/market/products').expect(200);
  });

  it('only system admins can do any of this', async () => {
    await api.as(owner).get('/platform-admin/plans').expect(404);
    await api
      .as(owner)
      .put(`/platform-admin/organizations/${storeId}/subscription`)
      .send({ planCode: 'pro', status: 'active' })
      .expect(404);
  });
});

describe('account support (M5)', () => {
  const admin = () => api.as(sysAdmin);

  it('hands an organization to another member and logs it', async () => {
    const res = await admin()
      .post(`/platform-admin/organizations/${storeId}/owner`)
      .send({ userId: manager.userId })
      .expect(200);
    expect(res.body).toEqual({ ownerId: manager.userId });
    const detail = await admin().get(`/platform-admin/organizations/${storeId}`).expect(200);
    const owners = detail.body.members.filter((m: { owner: boolean }) => m.owner);
    expect(owners.map((m: { user: { id: string } }) => m.user.id)).toEqual([manager.userId]);
    const log = await admin()
      .get(`/platform-admin/access-log?organization_id=${storeId}`)
      .expect(200);
    expect(log.body.items.map((e: { action: string }) => e.action)).toContain(
      'organization.transfer_owner',
    );
  });

  it('signs an account out everywhere', async () => {
    const res = await admin()
      .post(`/platform-admin/users/${owner.userId}/sign-out-everywhere`)
      .expect(200);
    expect(res.body.sessionsEnded).toBeGreaterThan(0);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: owner.refreshToken })
      .expect(401);
  });
});

describe('announcements and ads (M5)', () => {
  const admin = () => api.as(sysAdmin);
  let noticeId: string;
  let adId: string;

  it('the system admin writes a notice for stores and an ad for everyone', async () => {
    const notice = await admin()
      .post('/platform-admin/announcements')
      .send({
        kind: 'notice',
        title: 'Maintenance tonight',
        body: 'The app is down 02:00 to 03:00.',
        audience: { orgTypes: ['contractor'] },
        channels: ['in_app', 'push'],
      })
      .expect(201);
    noticeId = notice.body.id;
    expect(notice.body).toMatchObject({ status: 'draft', label: null });
    const ad = await admin()
      .post('/platform-admin/announcements')
      .send({
        kind: 'ad',
        title: 'Halal expo',
        body: 'Meet distributors.',
        channels: ['in_app', 'push'],
      })
      .expect(201);
    adId = ad.body.id;
    expect(ad.body.label).toBe('(광고)');
  });

  it('drafts are not shown; published notices reach their audience only', async () => {
    expect((await api.as(distOwner).get('/announcements').expect(200)).body.items).toEqual([]);
    await admin()
      .patch(`/platform-admin/announcements/${noticeId}`)
      .set('If-Match', '1')
      .send({ status: 'published' })
      .expect(200);
    await admin()
      .patch(`/platform-admin/announcements/${adId}`)
      .set('If-Match', '1')
      .send({ status: 'published' })
      .expect(200);
    const forStore = await api.as(manager).get('/announcements').expect(200);
    expect(forStore.body.items.map((a: { id: string }) => a.id)).toEqual([noticeId]);
    expect((await api.as(distOwner).get('/announcements').expect(200)).body.items).toEqual([]);
  });

  it('ads show only to people who opted in, and they can opt out again', async () => {
    const consents = await api
      .as(distOwner)
      .put('/announcements/consents')
      .send({ channel: 'in_app', consented: true })
      .expect(200);
    expect(
      consents.body.items.find((c: { channel: string }) => c.channel === 'in_app'),
    ).toMatchObject({
      consented: true,
    });
    const feed = await api.as(distOwner).get('/announcements').expect(200);
    expect(feed.body.items).toEqual([expect.objectContaining({ id: adId, label: '(광고)' })]);
    await api
      .as(distOwner)
      .put('/announcements/consents')
      .send({ channel: 'in_app', consented: false })
      .expect(200);
    expect((await api.as(distOwner).get('/announcements').expect(200)).body.items).toEqual([]);
  });

  it('counts who saw, clicked and dismissed', async () => {
    await api
      .as(manager)
      .post(`/announcements/${noticeId}/receipts`)
      .send({ event: 'clicked' })
      .expect(204);
    await api
      .as(manager)
      .post(`/announcements/${noticeId}/receipts`)
      .send({ event: 'dismissed' })
      .expect(204);
    expect((await api.as(manager).get('/announcements').expect(200)).body.items).toEqual([]);
    const stats = await admin().get(`/platform-admin/announcements/${noticeId}/stats`).expect(200);
    expect(stats.body).toMatchObject({ seen: 1, clicked: 1, dismissed: 1 });
  });

  it('sends push messages once: notices to the audience, ads only with push consent and by day', async () => {
    await api
      .as(distOwner)
      .put('/announcements/consents')
      .send({ channel: 'push', consented: true })
      .expect(200);
    const jobs = app.get(JobsService);
    const sent = await jobs.run('announcements-send');
    const night = isNight(new Date());
    // The notice reaches the store's two people; the ad reaches the distributor's owner by day.
    expect(sent).toBe(night ? 2 : 3);
    expect(await jobs.run('announcements-send')).toBe(0);
    const stats = await admin().get(`/platform-admin/announcements/${noticeId}/stats`).expect(200);
    expect(stats.body.messagesSent).toBe(2);
  });
});
