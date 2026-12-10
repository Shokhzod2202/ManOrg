/**
 * Decided 2026-12-10 (owner): smart defaults learn each person's choices per organization, show
 * them in Settings and forget them on request. Nobody sees another person's habits.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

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

  it('forgets everything on Clear, only for this person here', async () => {
    await api
      .as(worker, storeId)
      .post('/me/habits')
      .send({ key: 'stock.cover', value: '7' })
      .expect(200);
    const cleared = await api.as(admin, storeId).delete('/me/habits').expect(200);
    expect(cleared.body).toEqual({ cleared: 1 });
    expect((await api.as(admin, storeId).get('/me/habits').expect(200)).body.items).toEqual([]);
    expect((await api.as(worker, storeId).get('/me/habits').expect(200)).body.items).toHaveLength(
      1,
    );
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
