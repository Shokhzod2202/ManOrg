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
const me = () => api.as(w.a.employee, w.a.id);
const today = () => localDate('Asia/Seoul');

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

describe('End shift waits for the day’s output', () => {
  it('pauses instead of ending, and says why', async () => {
    const started = await me().post('/punch').send({ action: 'start' }).expect(200);
    expect(started.body).toMatchObject({ endNeedsOutput: true, openShiftDate: today() });
    const res = await me().post('/punch').send({ action: 'end' }).expect(200);
    expect(res.body).toMatchObject({
      status: 'paused',
      endRefused: { reason: 'OUTPUT_NEEDED', shiftDate: today() },
    });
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
    expect(card.body.endNeedsOutput).toBe(false);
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

  it('does not ask people with no products to log', async () => {
    const cleaner = await api.hireEmployee(w.a.id, w.a.admin, 'Cleaner');
    const as = api.as(cleaner, w.a.id);
    await as.post('/punch').send({ action: 'start' }).expect(200);
    const ended = await as.post('/punch').send({ action: 'end' }).expect(200);
    expect(ended.body.status).toBe('off');
  });
});
