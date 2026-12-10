/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md ORG-2, ORG-8): owners and
 * admins rename the organization (earlier names kept); ownership changes need the password again;
 * Transfer ownership makes the other member an owner and steps the caller down in one step.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let admin: Session;
let worker: Session;
let outsider: Session;
let orgId: string;
let otherId: string;
const PASSWORD = 'Password123!';

const memberOf = async (userId: string, as: Session = owner) =>
  (await api.as(as, orgId).get('/members').expect(200)).body.items.find(
    (m: { user: { id: string } }) => m.user.id === userId,
  ) as { id: string; version: number; owner: boolean; role: string };

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Founder');
  orgId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  admin = await api.hireEmployee(orgId, owner, 'Second Admin');
  worker = await api.hireEmployee(orgId, owner, 'Worker');
  const m = await memberOf(admin.userId);
  await api
    .as(owner, orgId)
    .patch(`/members/${m.id}`)
    .set('If-Match', String(m.version))
    .send({ role: 'admin' })
    .expect(200);
  outsider = await api.register('Outsider');
  otherId = await api.createOrganization(outsider, 'Other Mart', 'contractor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('renaming the organization', () => {
  it('an admin renames it; the old name is kept with who changed it, and audited', async () => {
    const p = await api.as(admin, orgId).get('/market/profile').expect(200);
    const res = await api
      .as(admin, orgId)
      .put('/market/profile/name')
      .set('If-Match', String(p.body.version))
      .send({ name: '  Itaewon Halal Mart ' })
      .expect(200);
    expect(res.body.name).toBe('Itaewon Halal Mart');
    const history = await api.as(owner, orgId).get('/market/profile/name-history').expect(200);
    expect(history.body.items[0]).toMatchObject({
      oldName: 'Halal Mart',
      newName: 'Itaewon Halal Mart',
      changedBy: 'Second Admin',
    });
    const rows = await auditFor(orgId, { organizationId: orgId, userId: owner.userId });
    expect(rows.find((r) => r.action === 'organization.rename')).toMatchObject({
      before: { name: 'Halal Mart' },
      after: { name: 'Itaewon Halal Mart' },
    });
  });

  it('refuses a stale version, an empty name and employees', async () => {
    await api
      .as(owner, orgId)
      .put('/market/profile/name')
      .set('If-Match', '1')
      .send({ name: 'Old copy' })
      .expect(409);
    const p = await api.as(owner, orgId).get('/market/profile').expect(200);
    const empty = await api
      .as(owner, orgId)
      .put('/market/profile/name')
      .set('If-Match', String(p.body.version))
      .send({ name: '  ' })
      .expect(400);
    expect(empty.body.error.fields.name).toBeDefined();
    await api
      .as(worker, orgId)
      .put('/market/profile/name')
      .set('If-Match', String(p.body.version))
      .send({ name: 'Mine now' })
      .expect(403);
    await api.as(worker, orgId).get('/market/profile/name-history').expect(403);
  });

  it('keeps each organization to its own history', async () => {
    const res = await api.as(outsider, otherId).get('/market/profile/name-history').expect(200);
    expect(res.body.items).toEqual([]);
    await api.as(outsider, orgId).get('/market/profile/name-history').expect(404);
  });
});

describe('ownership needs the password again', () => {
  it('refuses Make owner without the password or with a wrong one', async () => {
    const m = await memberOf(admin.userId);
    await api.as(owner, orgId).post(`/members/${m.id}/owner`).send({}).expect(400);
    const wrong = await api
      .as(owner, orgId)
      .post(`/members/${m.id}/owner`)
      .send({ password: 'not-it' })
      .expect(400);
    expect(wrong.body.error.fields.password).toBeDefined();
    expect((await memberOf(admin.userId)).owner).toBe(false);
  });

  it('only an owner transfers ownership', async () => {
    const m = await memberOf(worker.userId);
    await api
      .as(admin, orgId)
      .post(`/members/${m.id}/transfer-ownership`)
      .send({ password: PASSWORD })
      .expect(403);
  });

  it('transfers ownership in one step: they become owner, the caller stays an admin', async () => {
    const m = await memberOf(worker.userId);
    const res = await api
      .as(owner, orgId)
      .post(`/members/${m.id}/transfer-ownership`)
      .send({ password: PASSWORD })
      .expect(200);
    expect(res.body).toMatchObject({ owner: true, role: 'admin' });
    const me = await memberOf(owner.userId, worker);
    expect(me).toMatchObject({ owner: false, role: 'admin' });
    const rows = await auditFor(m.id, { organizationId: orgId, userId: worker.userId });
    expect(rows.some((r) => r.action === 'membership.owner_transfer')).toBe(true);
  });

  it('refuses handing ownership to yourself', async () => {
    const me = await memberOf(worker.userId, worker);
    await api
      .as(worker, orgId)
      .post(`/members/${me.id}/transfer-ownership`)
      .send({ password: PASSWORD })
      .expect(400);
  });
});
