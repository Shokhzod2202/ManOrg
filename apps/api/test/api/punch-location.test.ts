import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-29: when the organization asks for it, Start shift works only within the radius
 * of the bakery. The phone sends its position for the check; it is not stored.
 */
let app: INestApplication;
let api: Api;
let w: World;
const bakery = { latitude: 37.5665, longitude: 126.978 };
const admin = () => api.as(w.a.admin, w.a.id);
const worker = () => api.as(w.a.employee, w.a.id);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('Start shift at the bakery', () => {
  it('needs the bakery location before it can be switched on', async () => {
    const loc = await admin().get('/organization/location').expect(200);
    expect(loc.body.punchNeedsLocation).toBe(false);
    await admin()
      .put('/organization/location')
      .set('If-Match', String(loc.body.version))
      .send({ punchNeedsLocation: true })
      .expect(400);
    const set = await admin()
      .put('/organization/location')
      .set('If-Match', String(loc.body.version))
      .send({ ...bakery, radiusM: 100, punchNeedsLocation: true })
      .expect(200);
    expect(set.body).toMatchObject({ punchNeedsLocation: true, radiusM: 100 });
    const card = await worker().get('/punch/card').expect(200);
    expect(card.body).toMatchObject({ startNeedsLocation: true, startRadiusM: 100 });
  });

  it('refuses Start shift without a position or far from the bakery', async () => {
    const none = await worker().post('/punch').send({ action: 'start' }).expect(422);
    expect(none.body.error.code).toBe('LOCATION_NEEDED');
    // About 1.1 km north.
    const far = await worker()
      .post('/punch')
      .send({ action: 'start', location: { latitude: 37.5765, longitude: 126.978, accuracy: 10 } })
      .expect(422);
    expect(far.body.error.code).toBe('TOO_FAR_FROM_BAKERY');
    expect(far.body.error.message).toMatch(/about 11\d\d m/);
  });

  it('starts within the radius, allowing for the phone’s accuracy', async () => {
    // About 130 m away with 40 m accuracy: counted as within 100 m.
    const res = await worker()
      .post('/punch')
      .send({
        action: 'start',
        location: { latitude: 37.56767, longitude: 126.978, accuracy: 40 },
      })
      .expect(200);
    expect(res.body.status).toBe('working');
  });

  it('never asks for a position to pause, resume or end', async () => {
    await worker().post('/punch').send({ action: 'pause' }).expect(200);
    await worker().post('/punch').send({ action: 'resume' }).expect(200);
    await worker().post('/punch').send({ action: 'end' }).expect(200);
  });

  it('works as before when switched off', async () => {
    const loc = await admin().get('/organization/location').expect(200);
    await admin()
      .put('/organization/location')
      .set('If-Match', String(loc.body.version))
      .send({ punchNeedsLocation: false })
      .expect(200);
    await worker().post('/punch').send({ action: 'start' }).expect(200);
  });
});
