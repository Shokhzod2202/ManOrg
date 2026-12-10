/**
 * Decided 2026-12-10 (owner): smart defaults learn each person's choices per organization, show
 * them in Settings and forget them on request. Nobody sees another person's habits.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, asOwner, resetDatabase } from '../helpers/db';
import { HabitsService } from '../../src/me/habits.service';

let app: INestApplication;
let api: Api;
let admin: Session;
let worker: Session;
let storeId: string;
let otherId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  storeId = await api.createOrganization(admin, 'Habit Mart', 'contractor');
  otherId = await api.createOrganization(admin, 'Second Mart', 'contractor');
  worker = await api.hireEmployee(storeId, admin, 'Store Worker');
});

async function auditActions(organizationId: string): Promise<string[]> {
  const rows = await asOwner({ organizationId, userId: admin.userId }, (tx) =>
    tx.auditLog.findMany({
      where: { organizationId, action: { startsWith: 'habits.' } },
      select: { action: true },
    }),
  );
  return rows.map((r) => r.action);
}

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('smart defaults: habits (decided 2026-12-10)', () => {
  it('learns a choice once it was picked twice, the most picked one winning', async () => {
    const as = () => api.as(admin, storeId);
    const once = await as()
      .post('/me/habits')
      .send({ key: 'reports.view', value: 'hour' })
      .expect(200);
    expect(once.body).toEqual({ key: 'reports.view', value: null });
    const twice = await as()
      .post('/me/habits')
      .send({ key: 'reports.view', value: 'hour' })
      .expect(200);
    expect(twice.body.value).toBe('hour');
    await as().post('/me/habits').send({ key: 'reports.view', value: 'day' }).expect(200);
    const list = await as().get('/me/habits').expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({
        key: 'reports.view',
        value: 'hour',
        lastValue: 'day',
        counts: { hour: 2, day: 1 },
        uses: 3,
      }),
    ]);
  });

  it('keeps habits per person and per organization', async () => {
    const mine = await api.as(worker, storeId).get('/me/habits').expect(200);
    expect(mine.body.items).toEqual([]);
    const other = await api.as(admin, otherId).get('/me/habits').expect(200);
    expect(other.body.items).toEqual([]);
  });

  it('refuses keys and values it does not know', async () => {
    const as = () => api.as(admin, storeId);
    await as().post('/me/habits').send({ key: 'secret', value: 'x' }).expect(400);
    await as().post('/me/habits').send({ key: 'stock.cover', value: '999' }).expect(400);
    await api.as(admin).get('/me/habits').expect(400);
  });

  it('no longer clears with one tap: the old DELETE points to the new way', async () => {
    await api.as(admin, storeId).delete('/me/habits').expect(400);
    expect((await api.as(admin, storeId).get('/me/habits').expect(200)).body.items).toHaveLength(1);
  });

  it('deletes everything only with DELETE and the password, for this person here', async () => {
    await api
      .as(worker, storeId)
      .post('/me/habits')
      .send({ key: 'stock.cover', value: '7' })
      .expect(200);
    const as = () => api.as(admin, storeId);
    await as()
      .post('/me/habits/delete')
      .send({ scope: 'all', password: 'Password123!' })
      .expect(400);
    await as()
      .post('/me/habits/delete')
      .send({ scope: 'all', confirm: 'delete', password: 'Password123!' })
      .expect(400);
    const wrong = await as()
      .post('/me/habits/delete')
      .send({ scope: 'all', confirm: 'DELETE', password: 'nope-nope' })
      .expect(400);
    expect(wrong.body.error.fields).toHaveProperty('password');
    await as()
      .post('/me/habits/delete')
      .send({ scope: 'all', confirm: 'DELETE', password: 'Password123!', extra: 1 })
      .expect(400);
    const done = await as()
      .post('/me/habits/delete')
      .send({ scope: 'all', confirm: 'DELETE', password: 'Password123!' })
      .expect(200);
    expect(done.body.deleted).toBe(1);
    expect((await as().get('/me/habits').expect(200)).body.items).toEqual([]);
    expect((await api.as(worker, storeId).get('/me/habits').expect(200)).body.items).toHaveLength(
      1,
    );
    const audit = await auditActions(storeId);
    expect(audit).toContain('habits.delete');
  });

  it('keeps deleted items 30 days, does not relearn them, and restores them as they were', async () => {
    const as = () => api.as(admin, storeId);
    const deleted = await as().get('/me/habits/deleted').expect(200);
    expect(deleted.body.items).toEqual([
      expect.objectContaining({ key: 'reports.view', counts: { hour: 2, day: 1 }, uses: 3 }),
    ]);
    const item = deleted.body.items[0];
    expect(new Date(item.removeAfter).getTime() - new Date(item.deletedAt).getTime()).toBe(
      30 * 86_400_000,
    );
    // Not learned again while it waits in Recently deleted.
    await as().post('/me/habits').send({ key: 'reports.view', value: 'month' }).expect(200);
    expect((await as().get('/me/habits').expect(200)).body.items).toEqual([]);
    // Others cannot see or restore it.
    expect(
      (await api.as(worker, storeId).get('/me/habits/deleted').expect(200)).body.items,
    ).toEqual([]);
    await api.as(worker, storeId).post('/me/habits/restore').send({ scope: 'all' }).expect(404);
    expect((await api.as(admin, otherId).get('/me/habits/deleted').expect(200)).body.items).toEqual(
      [],
    );
    await as().post('/me/habits/restore').send({ scope: 'nope' }).expect(400);
    const back = await as().post('/me/habits/restore').send({ scope: 'reports.view' }).expect(200);
    expect(back.body).toEqual({ restored: 1 });
    expect((await as().get('/me/habits').expect(200)).body.items).toEqual([
      expect.objectContaining({ key: 'reports.view', value: 'hour', counts: { hour: 2, day: 1 } }),
    ]);
    expect(await auditActions(storeId)).toContain('habits.restore');
  });

  it('forgets one wrong guess with one tap, into Recently deleted', async () => {
    const as = () => api.as(admin, storeId);
    await as().post('/me/habits/forget').send({ key: 'secret' }).expect(400);
    const f = await as().post('/me/habits/forget').send({ key: 'reports.view' }).expect(200);
    expect(f.body.deleted).toBe(1);
    expect((await as().get('/me/habits').expect(200)).body.items).toEqual([]);
    expect((await as().get('/me/habits/deleted').expect(200)).body.items).toHaveLength(1);
    expect(await auditActions(storeId)).toContain('habits.forget');
  });

  it('removes items for good 30 days after they were deleted (daily job)', async () => {
    const habits = app.get(HabitsService);
    expect(await habits.purge(new Date(Date.now() + 29 * 86_400_000))).toBe(0);
    expect(await habits.purge(new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    expect((await api.as(admin, storeId).get('/me/habits/deleted').expect(200)).body.items).toEqual(
      [],
    );
    expect((await api.as(worker, storeId).get('/me/habits').expect(200)).body.items).toHaveLength(
      1,
    );
    expect(await auditActions(storeId)).toContain('habits.purge');
  });

  it('turns smart defaults off and on as a preference', async () => {
    const me = await api.as(admin).get('/me').expect(200);
    expect(me.body.preferences.smartDefaults).toBe(true);
    await api
      .as(admin)
      .patch('/me')
      .send({ preferences: { smartDefaults: false } })
      .expect(200);
    const off = await api.as(admin).get('/me').expect(200);
    expect(off.body.preferences.smartDefaults).toBe(false);
  });
});
