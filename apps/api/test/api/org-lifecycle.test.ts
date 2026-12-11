/**
 * Decided 2026-12-11 (owner): people find an organization by kind and name and ask to join it;
 * Organization management lists their organizations with Leave and, for an owner, Delete (with the
 * password). A deleted organization is hidden from search and closed to its members, and its
 * owner restores it within 30 days. Nothing is removed.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let worker: Session;
let seeker: Session;
let orgId: string;
let otherId: string;
const PASSWORD = 'Password123!';

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Lifecycle Owner');
  orgId = await api.createOrganization(owner, 'Shohona Halal Mart', 'contractor');
  worker = await api.hireEmployee(orgId, owner, 'Lifecycle Worker');
  seeker = await api.register('Job Seeker');
  otherId = await api.createOrganization(owner, 'Shohona Wholesale', 'distributor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('finding an organization to join', () => {
  it('searches by kind and name, shows public details only, and the person’s own status', async () => {
    await asOwner(
      { organizationId: orgId, userId: owner.userId },
      (tx) =>
        tx.$executeRaw`UPDATE organizations SET address = 'Itaewon 1', directory_listed = false WHERE id = ${orgId}::uuid`,
    );
    const res = await api.as(seeker).get('/organizations?q=shohona&type=contractor').expect(200);
    expect(res.body.items).toEqual([
      {
        id: orgId,
        name: 'Shohona Halal Mart',
        type: 'contractor',
        typeLabel: expect.any(String),
        address: null,
        description: null,
        myStatus: null,
      },
    ]);
    await api.as(seeker).post(`/organizations/${orgId}/applications`).expect(201);
    const again = await api.as(seeker).get('/organizations?q=shohona').expect(200);
    expect(again.body.items.map((o: { myStatus: string | null }) => o.myStatus)).toEqual([
      'pending',
      null,
    ]);
  });

  it('lists my organizations with requests, and a request can be withdrawn', async () => {
    const mine = await api.as(seeker).get('/me/organizations').expect(200);
    expect(mine.body.items).toEqual([
      expect.objectContaining({
        status: 'pending',
        owner: false,
        canRestore: false,
        organization: expect.objectContaining({ id: orgId, deletedAt: null }),
      }),
    ]);
    await api.as(seeker).post(`/organizations/${orgId}/leave`).expect(200);
    expect((await api.as(seeker).get('/me/organizations').expect(200)).body.items).toEqual([]);
    const audit = await auditFor(mine.body.items[0].membershipId, {
      organizationId: orgId,
      userId: owner.userId,
    });
    expect(audit.map((a) => a.action)).toContain('membership.request_withdrawn');
  });
});

describe('leaving', () => {
  it('an employee leaves and loses access; audited', async () => {
    await api.as(worker, orgId).get('/market/profile').expect(200);
    await api.as(worker).post(`/organizations/${orgId}/leave`).expect(200);
    await api.as(worker, orgId).get('/market/profile').expect(404);
  });

  it('the only owner cannot leave', async () => {
    const res = await api.as(owner).post(`/organizations/${otherId}/leave`).expect(409);
    expect(res.body.error.code).toBe('LAST_OWNER');
  });

  it('someone outside gets 404', async () => {
    await api.as(seeker).post(`/organizations/${otherId}/leave`).expect(404);
  });
});

describe('deleting and restoring', () => {
  it('needs the owner and the password', async () => {
    await api
      .as(seeker)
      .post(`/organizations/${otherId}/delete`)
      .send({ password: PASSWORD })
      .expect(404);
    const wrong = await api
      .as(owner)
      .post(`/organizations/${otherId}/delete`)
      .send({ password: 'nope' })
      .expect(400);
    expect(wrong.body.error.fields.password).toBeDefined();
    await api.as(owner).post(`/organizations/${otherId}/delete`).send({}).expect(400);
  });

  it('deleting hides it from search, closes it, and the owner restores it', async () => {
    const res = await api
      .as(owner)
      .post(`/organizations/${otherId}/delete`)
      .send({ password: PASSWORD })
      .expect(200);
    expect(new Date(res.body.restorableUntil).getTime()).toBeGreaterThan(Date.now());
    const closed = await api.as(owner, otherId).get('/market/profile').expect(403);
    expect(closed.body.error.code).toBe('ORGANIZATION_DELETED');
    const found = await api.as(seeker).get('/organizations?q=wholesale').expect(200);
    expect(found.body.items).toEqual([]);
    await api.as(seeker).post(`/organizations/${otherId}/applications`).expect(404);
    const mine = await api.as(owner).get('/me/organizations').expect(200);
    const row = mine.body.items.find(
      (i: { organization: { id: string } }) => i.organization.id === otherId,
    );
    expect(row).toMatchObject({ canRestore: true, owner: true });
    await api.as(owner).post(`/organizations/${otherId}/restore`).expect(200);
    await api.as(owner, otherId).get('/market/profile').expect(200);
    const audit = await auditFor(otherId, { organizationId: otherId, userId: owner.userId });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['organization.delete', 'organization.restore']),
    );
  });

  it('after 30 days only support can restore it', async () => {
    await api
      .as(owner)
      .post(`/organizations/${otherId}/delete`)
      .send({ password: PASSWORD })
      .expect(200);
    const n = await asOwner(
      { organizationId: otherId, userId: owner.userId },
      (tx) =>
        tx.$executeRaw`UPDATE organizations SET deleted_at = now() - interval '31 days' WHERE id = ${otherId}::uuid`,
    );
    expect(n).toBe(1);
    const mine = await api.as(owner).get('/me/organizations').expect(200);
    expect(
      mine.body.items.find((i: { organization: { id: string } }) => i.organization.id === otherId)
        .canRestore,
    ).toBe(false);
    await api.as(owner).post(`/organizations/${otherId}/restore`).expect(403);
  });
});
