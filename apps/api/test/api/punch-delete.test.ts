import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-01: an admin deletes a punch an admin added by mistake; punches cannot be put
 * in the future.
 */
let app: INestApplication;
let api: Api;
let w: World;
const admin = () => api.as(w.a.admin, w.a.id);
const day = () => addDays(localDate('Asia/Seoul'), -1);
const seoul = (time: string) => new Date(`${day()}T${time}:00+09:00`).toISOString();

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

const events = async () =>
  (
    await admin()
      .get(`/punch?from=${day()}&to=${day()}&employee_id=${w.a.employee.userId}`)
      .expect(200)
  ).body.days.flatMap((d: { sessions: { events: unknown[] }[] }) =>
    d.sessions.flatMap((s) => s.events),
  ) as { id: string; version: number; addedByAdmin?: boolean }[];

describe('deleting a punch an admin added', () => {
  it('refuses a punch in the future', async () => {
    const future = new Date(Date.now() + 3 * 3600_000).toISOString();
    const res = await admin()
      .post('/punch-events')
      .send({ employeeId: w.a.employee.userId, eventType: 'start', occurredAt: future })
      .expect(422);
    expect(res.body.error.code).toBe('PUNCH_IN_FUTURE');
  });

  it('deletes an added punch with its version, audited; others cannot', async () => {
    const added = (
      await admin()
        .post('/punch-events')
        .send({ employeeId: w.a.employee.userId, eventType: 'start', occurredAt: seoul('20:35') })
        .expect(201)
    ).body;
    expect((await events()).find((e) => e.id === added.id)?.addedByAdmin).toBe(true);
    await api
      .as(w.a.employee, w.a.id)
      .delete(`/punch/${added.id}`)
      .set('If-Match', '1')
      .expect(403);
    await api.as(w.b.admin, w.b.id).delete(`/punch/${added.id}`).set('If-Match', '1').expect(404);
    await admin().delete(`/punch/${added.id}`).expect(428);
    await admin().delete(`/punch/${added.id}`).set('If-Match', String(added.version)).expect(204);
    expect((await events()).some((e) => e.id === added.id)).toBe(false);
    const audit = await auditFor(added.id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['punch.add', 'punch.delete']);
    expect(audit[1]!.before).toMatchObject({ id: added.id, eventType: 'start' });

    // A punch the employee made is corrected, never deleted.
    const own = await api
      .as(w.a.employee, w.a.id)
      .post('/punch')
      .send({ action: 'start' })
      .expect(200);
    const ownId = own.body.current.events[0].id;
    const res = await admin().delete(`/punch/${ownId}`).set('If-Match', '1').expect(409);
    expect(res.body.error.code).toBe('PUNCH_NOT_ADDED_BY_ADMIN');
  });
});
