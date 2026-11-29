import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, PNG } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-30: recipes for products (ingredients, rules, steps with timers, photos and
 * videos), and cooking from them, several at once.
 */
let app: INestApplication;
let api: Api;
let w: World;
const admin = () => api.as(w.a.admin, w.a.id);
const cook = () => api.as(w.a.employee, w.a.id);
// The start of an MP4 file: a size, then "ftyp" and a brand.
const MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypisom', 'ascii'),
  Buffer.alloc(64, 1),
]);
let recipeId: string;
let photoKey: string;
let videoKey: string;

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

const body = (extra: Record<string, unknown> = {}) => ({
  productId: w.a.productId,
  description: 'Soft buns.',
  batchYield: 24,
  ingredients: [
    { ingredientId: w.a.ingredientId, name: 'Flour', quantity: 1000, unit: 'g' },
    { name: 'Salt', quantity: null, unit: '', note: 'to taste' },
  ],
  rules: ['Oven at 220 °C', 'Dough must double before shaping'],
  steps: [
    {
      id: 's1',
      title: 'Mix',
      text: 'Mix flour and water.',
      media: [{ kind: 'photo', key: photoKey }],
    },
    { id: 's2', title: 'Proof', text: 'Let it rise.', timerSeconds: 3600, background: true },
    { id: 's3', title: 'Bake', timerSeconds: 1500, media: [{ kind: 'video', key: videoKey }] },
  ],
  media: [{ kind: 'photo', key: photoKey }],
  ...extra,
});

describe('recipes', () => {
  it('take photos and videos, checked by their bytes', async () => {
    const photo = await admin().post('/recipe-media').attach('file', PNG, 'mix.png').expect(201);
    expect(photo.body).toMatchObject({ kind: 'photo' });
    photoKey = photo.body.key;
    const video = await admin().post('/recipe-media').attach('file', MP4, 'bake.mp4').expect(201);
    expect(video.body).toMatchObject({ kind: 'video' });
    videoKey = video.body.key;
    expect(videoKey).toMatch(/\.recipe\..*\.mp4$/);
    await admin()
      .post('/recipe-media')
      .attach('file', Buffer.from('not a picture'), 'x.txt')
      .expect(400);
    await cook().post('/recipe-media').attach('file', PNG, 'mix.png').expect(403);
  });

  it('are written by admins, one per product, and read by everyone', async () => {
    const made = await admin().post('/recipes').send(body()).expect(201);
    recipeId = made.body.id;
    expect(made.body).toMatchObject({
      title: 'Alpha Bread',
      batchYield: 24,
      rules: ['Oven at 220 °C', 'Dough must double before shaping'],
    });
    expect(made.body.steps[2].media[0]).toMatchObject({ kind: 'video' });
    expect(made.body.steps[2].media[0].url).toBeTruthy();
    await admin().post('/recipes').send(body()).expect(409);
    await cook().post('/recipes').send(body()).expect(403);
    const list = await cook().get('/recipes').expect(200);
    expect(list.body.items[0]).toMatchObject({
      id: recipeId,
      productName: 'Alpha Bread',
      steps: 3,
      timerSeconds: 5100,
      videos: 1,
    });
    await cook().get(`/recipes/${recipeId}`).expect(200);
    const audit = await auditFor(recipeId, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['recipe.create']);
  });

  it('are edited with the version, and keep files to their organization', async () => {
    const edited = await admin()
      .put(`/recipes/${recipeId}`)
      .set('If-Match', '1')
      .send(body({ title: 'Alpha Bread (soft)' }))
      .expect(200);
    expect(edited.body).toMatchObject({ title: 'Alpha Bread (soft)', version: 2 });
    await admin().put(`/recipes/${recipeId}`).set('If-Match', '1').send(body()).expect(409);
    // Another bakery's file key, or a product picture, is refused.
    const theirs = await api
      .as(w.b.admin, w.b.id)
      .post('/recipe-media')
      .attach('file', PNG, 'x.png')
      .expect(201);
    await admin()
      .put(`/recipes/${recipeId}`)
      .set('If-Match', '2')
      .send(body({ media: [{ kind: 'photo', key: theirs.body.key }] }))
      .expect(400);
    // Another organization cannot see it.
    await api.as(w.b.admin, w.b.id).get(`/recipes/${recipeId}`).expect(404);
    expect((await api.as(w.b.admin, w.b.id).get('/recipes').expect(200)).body.items).toEqual([]);
  });

  it('serve videos in parts, as phones need', async () => {
    const recipe = (await cook().get(`/recipes/${recipeId}`).expect(200)).body;
    const url = new URL(recipe.steps[2].media[0].url);
    const res = await request(app.getHttpServer())
      .get(url.pathname + url.search)
      .set('Range', 'bytes=0-9')
      .expect(206);
    expect(res.headers['content-range']).toBe(`bytes 0-9/${MP4.length}`);
    expect(res.headers['content-type']).toBe('video/mp4');
  });
});

describe('cooking', () => {
  let runId: string;

  it('starts several cooks at once, with amounts for the batches', async () => {
    const first = await cook().post('/recipe-runs').send({ recipeId, batches: 2 }).expect(201);
    runId = first.body.id;
    expect(first.body).toMatchObject({ batches: 2, pieces: 48, stepIndex: 0, status: 'cooking' });
    expect(first.body.ingredients[0]).toMatchObject({ name: 'Flour', quantity: 2000 });
    expect(first.body.timers).toEqual([]);
    await cook().post('/recipe-runs').send({ recipeId }).expect(201);
    const mine = await cook().get('/recipe-runs').expect(200);
    expect(mine.body.items).toHaveLength(2);
    expect(mine.body.serverTime).toBeTruthy();
  });

  it('starts a step’s timer when the step is reached; time can be added and the alarm dismissed', async () => {
    const proof = await cook().post(`/recipe-runs/${runId}/step`).send({ toStep: 1 }).expect(200);
    expect(proof.body.timers).toHaveLength(1);
    const timer = proof.body.timers[0];
    expect(timer).toMatchObject({ step: 1, label: 'Proof', done: false, dismissedAt: null });
    const ends = Date.parse(timer.endsAt) - Date.parse(proof.body.serverTime);
    expect(Math.round(ends / 1000)).toBe(3600);
    // A background timer keeps running while the cook goes on.
    const bake = await cook().post(`/recipe-runs/${runId}/step`).send({ toStep: 2 }).expect(200);
    expect(bake.body.timers).toHaveLength(2);
    // Back and forth again does not start the timer twice.
    await cook().post(`/recipe-runs/${runId}/step`).send({ toStep: 1 }).expect(200);
    const again = await cook().post(`/recipe-runs/${runId}/step`).send({ toStep: 2 }).expect(200);
    expect(again.body.timers).toHaveLength(2);
    const added = await cook()
      .post(`/recipe-runs/${runId}/timer`)
      .send({ timerId: timer.id, action: 'add', seconds: 60 })
      .expect(200);
    const t = added.body.timers.find((x: { id: string }) => x.id === timer.id);
    expect(Date.parse(t.endsAt) - Date.parse(timer.endsAt)).toBe(60_000);
    const dismissed = await cook()
      .post(`/recipe-runs/${runId}/timer`)
      .send({ timerId: timer.id, action: 'dismiss' })
      .expect(200);
    expect(
      dismissed.body.timers.find((x: { id: string }) => x.id === timer.id).dismissedAt,
    ).not.toBeNull();
    await cook().post(`/recipe-runs/${runId}/step`).send({ toStep: 3 }).expect(400);
  });

  it('each person cooks their own; admins see and help everyone; finished cooks are closed', async () => {
    const other = await api.hireEmployee(w.a.id, w.a.admin, 'Other Cook');
    await api.as(other, w.a.id).post(`/recipe-runs/${runId}/step`).send({ toStep: 0 }).expect(404);
    expect(
      (await api.as(other, w.a.id).get('/recipe-runs?all=true').expect(200)).body.items,
    ).toEqual([]);
    const everyone = await admin().get('/recipe-runs?all=true').expect(200);
    expect(everyone.body.items.length).toBeGreaterThanOrEqual(2);
    expect(everyone.body.items[0].employee.name).toBeTruthy();
    const done = await cook().post(`/recipe-runs/${runId}/finish`).expect(200);
    expect(done.body).toMatchObject({ status: 'done' });
    expect(done.body.timers.every((x: { dismissedAt: string | null }) => x.dismissedAt)).toBe(true);
    await cook().post(`/recipe-runs/${runId}/step`).send({ toStep: 0 }).expect(409);
    await api.as(w.b.admin, w.b.id).post(`/recipe-runs/${runId}/stop`).expect(404);
  });

  it('a deleted recipe leaves the list; a cook in progress keeps its copy', async () => {
    const running = (await cook().get('/recipe-runs').expect(200)).body.items.find(
      (r: { status: string }) => r.status === 'cooking',
    );
    await cook().delete(`/recipes/${recipeId}`).expect(403);
    await admin().delete(`/recipes/${recipeId}`).expect(204);
    expect((await cook().get('/recipes').expect(200)).body.items).toEqual([]);
    const still = await cook()
      .post(`/recipe-runs/${running.id}/step`)
      .send({ toStep: 1 })
      .expect(200);
    expect(still.body.steps).toHaveLength(3);
  });
});
