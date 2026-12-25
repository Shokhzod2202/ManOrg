import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-26 (owner): a store's hours by month as in the Bakery app. Admins log salary
 * advances, only the owner sees and sets hourly pay, Managers and staff see their own.
 */
let app: INestApplication;
let api: Api;
let w: World;
let manager: Session & { membershipId: string };
let staff: Session & { membershipId: string };
const day = addDays(localDate('Asia/Seoul'), -1);
const month = day.slice(0, 7);
const as = (who: Session) => api.as(who, w.contractor.id);
const owner = () => as(w.contractor.admin);
const patchMember = async (userId: string, body: object) => {
  const members = await owner().get('/members').expect(200);
  const m = members.body.items.find((x: { user: { id: string } }) => x.user.id === userId);
  await owner().patch(`/members/${m.id}`).set('If-Match', String(m.version)).send(body).expect(200);
};

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  manager = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  staff = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Staff');
  await patchMember(manager.userId, { manager: true });
  for (const [eventType, time] of [
    ['start', '09:00'],
    ['end', '17:00'],
  ])
    await owner()
      .post('/punch-events')
      .send({
        employeeId: staff.userId,
        eventType,
        occurredAt: new Date(`${day}T${time}:00+09:00`).toISOString(),
      })
      .expect(201);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('hours, advances and hourly pay in a store', () => {
  let advanceId: string;

  it('an admin logs an advance; Managers and staff cannot', async () => {
    const body = { employeeId: staff.userId, amount: 100_000, paidOn: day, note: 'Rent' };
    await as(manager).post('/salary-advances').send(body).expect(403);
    await as(staff).post('/salary-advances').send(body).expect(403);
    await owner()
      .post('/salary-advances')
      .send({ ...body, amount: 0 })
      .expect(400);
    advanceId = (await owner().post('/salary-advances').send(body).expect(201)).body.id;
    // A person of another organization is not found here.
    await owner()
      .post('/salary-advances')
      .send({ ...body, employeeId: w.b.admin.userId })
      .expect(404);
    await api
      .as(w.b.admin, w.b.id)
      .post(`/salary-advances/${advanceId}/cancel`)
      .send({})
      .expect(404);
  });

  it('only the owner sees and sets hourly pay', async () => {
    const path = `/employees/${staff.userId}/hourly-rate`;
    await as(manager).put(path).send({ hourlyRate: 12_000 }).expect(403);
    await as(staff).put(path).send({ hourlyRate: 12_000 }).expect(403);
    await owner().put(path).send({ hourlyRate: 12_000 }).expect(200);
    // Another admin, who is not the owner, reads the hours without the pay.
    const second = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Second Admin');
    await patchMember(second.userId, { role: 'admin' });
    await as(second).put(path).send({ hourlyRate: 1 }).expect(403);
    const seen = await as(second).get(`/work-hours?month=${month}`).expect(200);
    const row = seen.body.people.find(
      (p: { employee: { id: string } }) => p.employee.id === staff.userId,
    );
    expect(row).toMatchObject({ minutes: 480, hourlyRate: null, laborCost: null });
    expect(row.advances.total).toBe(100_000);
    const mine = await owner().get(`/work-hours?month=${month}`).expect(200);
    expect(
      mine.body.people.find((p: { employee: { id: string } }) => p.employee.id === staff.userId)
        .hourlyRate,
    ).toBe(12_000);
    // Admins log no hours, so none is listed.
    expect(mine.body.people.map((p: { employee: { id: string } }) => p.employee.id).sort()).toEqual(
      [manager.userId, staff.userId].sort(),
    );
  });

  it('a Manager and staff see only their own month, never the pay', async () => {
    const m = await as(manager).get(`/work-hours?month=${month}`).expect(200);
    expect(m.body.people.map((p: { employee: { id: string } }) => p.employee.id)).toEqual([
      manager.userId,
    ]);
    await as(manager).get(`/work-hours?employee_id=${staff.userId}`).expect(403);
    const s = await as(staff).get(`/work-hours?month=${month}`).expect(200);
    expect(s.body.people).toHaveLength(1);
    expect(s.body.people[0]).toMatchObject({ minutes: 480, hourlyRate: null, laborCost: null });
    expect(s.body.people[0].advances.items[0]).toMatchObject({ amount: 100_000, note: 'Rent' });
  });

  it('a cancelled advance stays listed and no longer counts', async () => {
    await as(manager).post(`/salary-advances/${advanceId}/cancel`).send({}).expect(403);
    await owner().post(`/salary-advances/${advanceId}/cancel`).send({}).expect(200);
    const s = await as(staff).get(`/work-hours?month=${month}`).expect(200);
    expect(s.body.people[0].advances.total).toBe(0);
    expect(s.body.people[0].advances.items[0].cancelledAt).toBeTruthy();
  });
});
