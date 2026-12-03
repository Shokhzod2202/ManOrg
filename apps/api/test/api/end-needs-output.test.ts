import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDate } from '../../src/common/time';
import { Api, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-29: End shift without the day's output logged pauses the shift instead and asks
 * for the output; once it is logged (even "nothing made"), End shift ends it.
 */
let app: INestApplication;
let api: Api;
let w: World;
let baker: Awaited<ReturnType<Api['hireEmployee']>>;
const me = () => api.as(baker, w.a.id);
const today = () => localDate('Asia/Seoul');

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  // Someone with no output saved yet today, with a product to log.
  baker = await api.hireEmployee(w.a.id, w.a.admin, 'Day Baker');
  await api
    .as(w.a.admin, w.a.id)
    .put(`/employees/${baker.userId}/products`)
    .send({ productIds: [w.a.productId] })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('End shift waits for the day’s output', () => {
  it('pauses instead of ending, and says why', async () => {
    const started = await me().post('/punch').send({ action: 'start' }).expect(200);
    expect(started.body).toMatchObject({ endNeedsOutput: true, openShiftDate: today() });
    const res = await me().post('/punch').send({ action: 'end' }).expect(200);
    expect(res.body).toMatchObject({
      status: 'paused',
      endRequested: true,
      endRefused: { reason: 'OUTPUT_NEEDED', shiftDate: today() },
    });
    // Decided 2026-12-03: the card remembers End shift was pressed, for "Save output and end shift".
    const card = await me().get('/punch/card').expect(200);
    expect(card.body).toMatchObject({ endRequested: true, endNeedsOutput: true });
    // Pressing End shift again while paused changes nothing.
    const again = await me().post('/punch').send({ action: 'end' }).expect(200);
    expect(again.body.status).toBe('paused');
    expect(again.body.current.events.map((e: { eventType: string }) => e.eventType)).toEqual([
      'start',
      'pause',
    ]);
  });

  it('ends once the output is logged', async () => {
    await me()
      .put(`/output/${today()}`)
      .send({ lines: [{ productId: w.a.productId, quantity: 12, teamId: null }] })
      .expect(200);
    const card = await me().get('/punch/card').expect(200);
    expect(card.body).toMatchObject({ endNeedsOutput: false, endRequested: true });
    const ended = await me().post('/punch').send({ action: 'end' }).expect(200);
    expect(ended.body).toMatchObject({ status: 'off', endRefused: null });
  });

  it('counts "nothing made" and a teammate’s team line as logged', async () => {
    const helper = await api.hireEmployee(w.a.id, w.a.admin, 'Helper');
    await api
      .as(w.a.admin, w.a.id)
      .put(`/employees/${helper.userId}/products`)
      .send({ productIds: [w.a.productId] })
      .expect(200);
    const team = (
      await me()
        .post('/teams')
        .send({ name: 'Pair', memberIds: [helper.userId] })
        .expect(201)
    ).body;
    await me()
      .put(`/output/${today()}`)
      .send({
        lines: [
          { productId: w.a.productId, quantity: 12, teamId: null },
          { productId: w.a.productId, quantity: 20, teamId: team.id },
        ],
        confirmAlone: true,
      })
      .expect(200);
    const as = api.as(helper, w.a.id);
    await as.post('/punch').send({ action: 'start' }).expect(200);
    const ended = await as.post('/punch').send({ action: 'end' }).expect(200);
    expect(ended.body.status).toBe('off');
  });

  // Decided 2026-12-02: every employee, with products or not, logs output (or "nothing made").
  it('asks people with no products too; "nothing made" lets them end', async () => {
    const cleaner = await api.hireEmployee(w.a.id, w.a.admin, 'Cleaner');
    const as = api.as(cleaner, w.a.id);
    await as.post('/punch').send({ action: 'start' }).expect(200);
    const refused = await as.post('/punch').send({ action: 'end' }).expect(200);
    expect(refused.body).toMatchObject({
      status: 'paused',
      endRefused: { reason: 'OUTPUT_NEEDED' },
    });
    await as.put(`/output/${today()}`).send({ lines: [], madeNothing: true }).expect(200);
    const ended = await as.post('/punch').send({ action: 'end' }).expect(200);
    expect(ended.body.status).toBe('off');
    // Decided 2026-12-03: the admins are told, once a day, with who and which day.
    await as.put(`/output/${today()}`).send({ lines: [], madeNothing: true }).expect(200);
    const inbox = await api.as(w.a.admin).get('/notifications').expect(200);
    const told = inbox.body.items.filter(
      (n: { type: string; payload: { byId: string } }) =>
        n.type === 'output.nothing' && n.payload.byId === cleaner.userId,
    );
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      payload: { date: today(), name: 'Cleaner' },
      details: { by: 'Cleaner' },
    });
  });

  it('a normal pause is not an End shift; End on a break marks it', async () => {
    const mixer = await api.hireEmployee(w.a.id, w.a.admin, 'Mixer');
    const as = api.as(mixer, w.a.id);
    await as.post('/punch').send({ action: 'start' }).expect(200);
    const onBreak = await as.post('/punch').send({ action: 'pause' }).expect(200);
    expect(onBreak.body.endRequested).toBe(false);
    const end = await as.post('/punch').send({ action: 'end' }).expect(200);
    expect(end.body).toMatchObject({ status: 'paused', endRequested: true });
    // Resuming work clears it.
    const back = await as.post('/punch').send({ action: 'resume' }).expect(200);
    expect(back.body.endRequested).toBe(false);
  });

  it('"made nothing" with numbers is refused', async () => {
    await me()
      .put(`/output/${today()}`)
      .send({ lines: [{ productId: w.a.productId, quantity: 3, teamId: null }], madeNothing: true })
      .expect(400);
  });

  it('flags a shift that ended without output, for the admins', async () => {
    const helper = await api.hireEmployee(w.a.id, w.a.admin, 'Late Leaver');
    const now = Date.now();
    // A shift an admin closed for them a moment ago, with no output logged.
    for (const [eventType, ago] of [
      ['start', 3],
      ['end', 1],
    ] as const) {
      await api
        .as(w.a.admin, w.a.id)
        .post('/punch-events')
        .send({
          employeeId: helper.userId,
          eventType,
          occurredAt: new Date(now - ago * 60_000).toISOString(),
        })
        .expect(201);
    }
    const day = (
      await api
        .as(w.a.admin, w.a.id)
        .get(`/punch?from=${today()}&to=${today()}&employee_id=${helper.userId}`)
        .expect(200)
    ).body.days[0];
    // Within the first minutes of a day the shift began yesterday; nothing to check then.
    if (day.sessions.length) {
      expect(day.flags.map((f: { code: string }) => f.code)).toContain('NO_OUTPUT');
    }
  });
});
