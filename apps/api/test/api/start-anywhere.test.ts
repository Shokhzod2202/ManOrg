import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-26 (owner): a store's managers work in several places, so an admin chooses per
 * person who may start a shift anywhere: on for managers, off for staff until switched.
 */
let app: INestApplication;
let api: Api;
let w: World;
let manager: Session & { membershipId: string };
let staff: Session & { membershipId: string };
const store = { latitude: 37.5665, longitude: 126.978 };
const far = { latitude: 37.5765, longitude: 126.978, accuracy: 10 };
const admin = () => api.as(w.contractor.admin, w.contractor.id);
const as = (who: Session) => api.as(who, w.contractor.id);

async function member(userId: string) {
  const res = await admin().get('/members').expect(200);
  return res.body.items.find((m: { user: { id: string } }) => m.user.id === userId) as {
    id: string;
    startAnywhere: boolean;
    version: number;
  };
}
async function change(userId: string, body: object, by = admin()) {
  const m = await member(userId);
  return by.patch(`/members/${m.id}`).set('If-Match', String(m.version)).send(body);
}
const card = async (who: Session) =>
  (await as(who).get('/punch/card').expect(200)).body as { needsLocation: boolean };

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  manager = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  staff = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Staff');
  const loc = await admin().get('/organization/location').expect(200);
  await admin()
    .put('/organization/location')
    .set('If-Match', String(loc.body.version))
    .send({ ...store, radiusM: 100, punchNeedsLocation: true })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('who may start a shift anywhere', () => {
  it('staff may not, until they become a manager', async () => {
    expect((await member(manager.userId)).startAnywhere).toBe(false);
    expect((await card(manager)).needsLocation).toBe(true);
    const res = await change(manager.userId, { role: 'employee', manager: true });
    expect(res.status).toBe(200);
    expect(res.body.startAnywhere).toBe(true);
    expect(await card(manager)).toMatchObject({ needsLocation: false, startNeedsLocation: false });
  });

  it('a manager punches with no position and far away, without a flag or a notice', async () => {
    await as(manager).post('/punch').send({ action: 'start' }).expect(200);
    const paused = await as(manager)
      .post('/punch')
      .send({ action: 'pause', location: far })
      .expect(200);
    expect(paused.body.outsideNotice).toBeNull();
    await as(manager).post('/punch').send({ action: 'resume' }).expect(200);
    await as(manager).post('/punch').send({ action: 'end' }).expect(200);
    const notes = await admin().get('/notifications').expect(200);
    expect(
      notes.body.items.filter((n: { type: string }) => n.type === 'punch.outside'),
    ).toHaveLength(0);
  });

  it('staff keep to the store’s rule until an admin switches it on; audited', async () => {
    const refused = await as(staff)
      .post('/punch')
      .send({ action: 'start', location: far })
      .expect(422);
    expect(refused.body.error.code).toBe('TOO_FAR_FROM_BAKERY');
    const on = await change(staff.userId, { startAnywhere: true });
    expect(on.status).toBe(200);
    expect(on.body.startAnywhere).toBe(true);
    await as(staff).post('/punch').send({ action: 'start', location: far }).expect(200);
    const rows = (
      await auditFor(on.body.id, {
        organizationId: w.contractor.id,
        userId: w.contractor.admin.userId,
      })
    ).filter((r) => r.action === 'membership.start_anywhere');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: w.contractor.admin.userId,
      before: expect.objectContaining({ startAnywhere: null }),
      after: expect.objectContaining({ startAnywhere: true }),
    });
  });

  it('an admin holds a manager to the rule; a new role goes back to its own rule', async () => {
    expect((await change(manager.userId, { startAnywhere: false })).body.startAnywhere).toBe(false);
    expect((await card(manager)).needsLocation).toBe(true);
    await as(manager).post('/punch').send({ action: 'start' }).expect(422);
    expect((await change(manager.userId, { manager: false })).body.startAnywhere).toBe(false);
    expect((await change(manager.userId, { manager: true })).body.startAnywhere).toBe(true);
    // Something else changed about the person: the choice stays.
    await change(manager.userId, { startAnywhere: false });
    expect((await change(manager.userId, { title: 'Shift lead' })).body.startAnywhere).toBe(false);
  });

  it('is for a store’s admins to set, on people who log hours', async () => {
    expect((await change(staff.userId, { startAnywhere: false }, as(manager))).status).toBe(403);
    expect((await change(staff.userId, { startAnywhere: false }, as(staff))).status).toBe(403);
    expect((await change(staff.userId, { startAnywhere: 'yes' })).status).toBe(400);
    const own = await change(w.contractor.admin.userId, { startAnywhere: true });
    expect(own.status).toBe(422);
    expect(own.body.error.code).toBe('STORE_ADMINS_LOG_NO_HOURS');
    const m = await member(staff.userId);
    await api
      .as(w.a.admin, w.a.id)
      .patch(`/members/${m.id}`)
      .set('If-Match', String(m.version))
      .send({ startAnywhere: true })
      .expect(404);
  });

  it('is not for a bakery', async () => {
    const list = await api.as(w.a.admin, w.a.id).get('/members').expect(200);
    const worker = list.body.items.find(
      (m: { user: { id: string } }) => m.user.id === w.a.employee.userId,
    );
    expect(worker.startAnywhere).toBe(false);
    const res = await api
      .as(w.a.admin, w.a.id)
      .patch(`/members/${worker.id}`)
      .set('If-Match', String(worker.version))
      .send({ startAnywhere: true })
      .expect(422);
    expect(res.body.error.code).toBe('START_ANYWHERE_STORES_ONLY');
  });
});
