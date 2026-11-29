import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { outputDateFor } from '../../src/shifts/shifts.service';
import { type Session as Shift } from '../../src/shifts/timesheet';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-29: output counts on the day a shift started. A night shift logged the morning
 * after landed on the wrong day (hours on one day, output on the next); the punch card now says
 * which day output belongs to, admins can move a day's output, and a new application notice says
 * who applied.
 */
let app: INestApplication;
let api: Api;
let w: World;
const tz = 'Asia/Seoul';
const today = () => localDate(tz);
const yesterday = () => addDays(today(), -1);
const seoul = (date: string, time: string) => new Date(`${date}T${time}:00+09:00`).toISOString();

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

const at = (date: string, time: string) => new Date(seoul(date, time));
const shift = (start: Date, end: Date | null, status: Shift['status'] = 'ended'): Shift => ({
  startedAt: start,
  endedAt: end,
  status,
  intervals: [],
  events: [],
});

describe('which day output counts on', () => {
  const d = '2026-11-26';
  const prev = '2026-11-25';
  it('is the start day of a night shift still open or ended today', () => {
    expect(outputDateFor([shift(at(prev, '22:22'), null, 'working')], tz, d)).toBe(prev);
    expect(outputDateFor([shift(at(prev, '22:22'), null, 'paused')], tz, d)).toBe(prev);
    expect(outputDateFor([shift(at(prev, '22:22'), at(d, '13:51'))], tz, d)).toBe(prev);
  });
  it('is today otherwise', () => {
    expect(outputDateFor([], tz, d)).toBe(d);
    expect(outputDateFor([shift(at(d, '08:00'), null, 'working')], tz, d)).toBe(d);
    // Yesterday's day shift ended yesterday.
    expect(outputDateFor([shift(at(prev, '08:00'), at(prev, '17:00'))], tz, d)).toBe(d);
    // A shift started two days ago is past what an employee may log.
    expect(outputDateFor([shift(at('2026-11-24', '22:00'), null, 'working')], tz, d)).toBe(d);
  });

  it('is on the punch card', async () => {
    const baker = await api.hireEmployee(w.a.id, w.a.admin, 'Night Baker');
    const card = await api.as(baker, w.a.id).get('/punch/card').expect(200);
    expect(card.body.outputDate).toBe(today());
    await api
      .as(w.a.admin, w.a.id)
      .post('/punch-events')
      .send({
        employeeId: baker.userId,
        eventType: 'start',
        occurredAt: seoul(yesterday(), '23:50'),
      })
      .expect(201);
    const night = await api.as(baker, w.a.id).get('/punch/card').expect(200);
    // Started before midnight and still open: output belongs to yesterday.
    expect(night.body).toMatchObject({ openShiftDate: yesterday(), outputDate: yesterday() });
  });
});

describe('admins move output to the day the shift started', () => {
  it('moves the lines and the saved day, audited', async () => {
    await api
      .as(w.a.employee, w.a.id)
      .put(`/output/${today()}`)
      .send({
        lines: [{ productId: w.a.productId, quantity: 193, teamId: null }],
        cleaningHours: 1,
      })
      .expect(200);
    const res = await api
      .as(w.a.admin, w.a.id)
      .post(`/output/${today()}/move`)
      .send({ employeeId: w.a.employee.userId, toDate: yesterday() })
      .expect(200);
    expect(res.body).toMatchObject({
      from: today(),
      to: yesterday(),
      lines: [{ productId: w.a.productId, quantity: 193 }],
      cleaningHours: 1,
    });
    const days = (
      await api
        .as(w.a.employee, w.a.id)
        .get(`/output?from=${yesterday()}&to=${today()}`)
        .expect(200)
    ).body.days;
    expect(days[0]).toMatchObject({ date: yesterday(), creditedQuantity: 193, cleaningHours: 1 });
    expect(days[1]).toMatchObject({ date: today(), creditedQuantity: 0, cleaningHours: 0 });
    const audit = await auditFor(w.a.employee.userId, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.at(-1)).toMatchObject({
      action: 'output.moved',
      before: expect.objectContaining({ date: today() }),
      after: expect.objectContaining({ date: yesterday() }),
    });
  });

  it('refuses a day that already has output, an empty day and employees', async () => {
    await api
      .as(w.a.employee, w.a.id)
      .put(`/output/${today()}`)
      .send({ lines: [{ productId: w.a.productId, quantity: 5, teamId: null }] })
      .expect(200);
    const taken = await api
      .as(w.a.admin, w.a.id)
      .post(`/output/${today()}/move`)
      .send({ employeeId: w.a.employee.userId, toDate: yesterday() })
      .expect(409);
    expect(taken.body.error.code).toBe('OUTPUT_EXISTS');
    const empty = await api
      .as(w.a.admin, w.a.id)
      .post(`/output/${addDays(today(), -5)}/move`)
      .send({ employeeId: w.a.employee.userId, toDate: addDays(today(), -6) })
      .expect(422);
    expect(empty.body.error.code).toBe('NOTHING_TO_MOVE');
    await api
      .as(w.a.admin, w.a.id)
      .post(`/output/${today()}/move`)
      .send({ employeeId: w.a.employee.userId, toDate: addDays(today(), 1) })
      .expect(422);
    await api
      .as(w.a.employee, w.a.id)
      .post(`/output/${today()}/move`)
      .send({ employeeId: w.a.employee.userId, toDate: addDays(today(), -3) })
      .expect(403);
    // Another bakery's admin cannot reach this person.
    await api
      .as(w.b.admin, w.b.id)
      .post(`/output/${today()}/move`)
      .send({ employeeId: w.a.employee.userId, toDate: addDays(today(), -3) })
      .expect(404);
  });
});

describe('a new application tells the admins who applied', () => {
  it('names the applicant in the notice', async () => {
    const person = await api.register('Dilmurod Apply');
    await api.as(person).post(`/organizations/${w.contractor.id}/applications`).expect(201);
    const inbox = await api.as(w.contractor.admin).get('/notifications').expect(200);
    const notice = inbox.body.items.find((n: { type: string }) => n.type === 'application.created');
    expect(notice).toMatchObject({
      organizationId: w.contractor.id,
      payload: { kind: 'employee', name: 'Dilmurod Apply' },
    });
  });
});
