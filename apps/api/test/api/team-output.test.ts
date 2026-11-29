import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-29: a team's cooking counts once. One person's team line shows for the other
 * and is shared equally; the second person logging it again is told it is already logged; a
 * different number goes to the first person to decide; making more alone is confirmed first.
 */
let app: INestApplication;
let api: Api;
let w: World;
let a: Session;
let b: Session;
let teamA: string;
let teamB: string;
const day = () => localDate('Asia/Seoul');
const as = (s: Session) => api.as(s, w.a.id);
const myDay = async (s: Session) =>
  (await as(s).get(`/output?from=${day()}&to=${day()}`).expect(200)).body.days[0];

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  a = w.a.employee;
  b = await api.hireEmployee(w.a.id, w.a.admin, 'Bobur');
  await api
    .as(w.a.admin, w.a.id)
    .put(`/employees/${b.userId}/products`)
    .send({ productIds: [w.a.productId] })
    .expect(200);
  // Each made their own team with the other.
  teamA = (
    await as(a)
      .post('/teams')
      .send({ name: 'Morning', memberIds: [b.userId] })
      .expect(201)
  ).body.id;
  teamB = (
    await as(b)
      .post('/teams')
      .send({ name: 'Pilaf pair', memberIds: [a.userId] })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('team output counted once', () => {
  it('shows one person’s team line in the other’s output, shared equally', async () => {
    await as(a)
      .put(`/output/${day()}`)
      .send({ lines: [{ productId: w.a.productId, quantity: 20, teamId: teamA }] })
      .expect(200);
    const bDay = await myDay(b);
    expect(bDay.team).toHaveLength(1);
    expect(bDay.team[0]).toMatchObject({ quantity: 20, creditedQuantity: 10, loggedBy: a.userId });
  });

  it('tells the second person it is already logged and does not count it twice', async () => {
    const res = await as(b)
      .put(`/output/${day()}`)
      .send({ lines: [{ productId: w.a.productId, quantity: 20, teamId: teamB }] })
      .expect(200);
    expect(res.body.notices).toEqual([
      expect.objectContaining({
        kind: 'already_logged',
        loggedBy: { id: a.userId, name: expect.any(String) },
        quantity: 20,
        yours: 20,
        asked: false,
      }),
    ]);
    expect((await myDay(b)).team).toHaveLength(1);
    const all = await api
      .as(w.a.admin, w.a.id)
      .get(`/dashboard/shift-output?date=${day()}`)
      .expect(200);
    expect(
      all.body.totals.find((t: { productId: string }) => t.productId === w.a.productId).quantity,
    ).toBe(20);
    expect((await as(a).get('/output/disputes').expect(200)).body.items).toEqual([]);
  });

  it('asks the first person when the second logs a different number', async () => {
    const res = await as(b)
      .put(`/output/${day()}`)
      .send({ lines: [{ productId: w.a.productId, quantity: 19, teamId: teamB }] })
      .expect(200);
    expect(res.body.notices[0]).toMatchObject({ quantity: 20, yours: 19, asked: true });
    const open = (await as(a).get('/output/disputes').expect(200)).body.items;
    expect(open).toEqual([
      expect.objectContaining({
        loggedQuantity: 20,
        quantity: 19,
        raisedBy: expect.objectContaining({ id: b.userId }),
      }),
    ]);
    const notes = await as(a).get('/notifications').expect(200);
    expect(notes.body.items.map((n: { type: string }) => n.type)).toContain('output.dispute');
    // Only the person who logged it answers.
    await as(b)
      .post(`/output/disputes/${open[0].id}/decision`)
      .send({ decision: 'change' })
      .expect(404);
    await as(a)
      .post(`/output/disputes/${open[0].id}/decision`)
      .send({ decision: 'change' })
      .expect(200);
    await as(a)
      .post(`/output/disputes/${open[0].id}/decision`)
      .send({ decision: 'keep' })
      .expect(409);
    const aDay = await myDay(a);
    expect(aDay.team[0]).toMatchObject({ quantity: 19 });
    const told = await as(b).get('/notifications').expect(200);
    expect(told.body.items.map((n: { type: string }) => n.type)).toContain(
      'output.dispute_decided',
    );
    const audit = await auditFor(open[0].id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((x) => x.action)).toContain('output.dispute');
  });

  it('asks before counting more made alone on a day made in a team', async () => {
    const lines = [
      { productId: w.a.productId, quantity: 19, teamId: teamA },
      { productId: w.a.productId, quantity: 10, teamId: null },
    ];
    const asked = await as(a).put(`/output/${day()}`).send({ lines }).expect(409);
    expect(asked.body.error.code).toBe('CONFIRM_ALONE');
    const saved = await as(a)
      .put(`/output/${day()}`)
      .send({ lines, confirmAlone: true })
      .expect(200);
    expect(saved.body.personal).toEqual([expect.objectContaining({ quantity: 10 })]);
    expect(saved.body.creditedQuantity).toBe(19.5);
    // Saving the same numbers again does not ask again.
    await as(a).put(`/output/${day()}`).send({ lines }).expect(200);
  });
});
