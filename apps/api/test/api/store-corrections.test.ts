import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-26 (owner): stores correct shifts as the Bakery app does (SHF-4, SHF-5). Staff
 * and managers ask, only admins decide, and a waiting correction shows in the admins' Actions.
 */
let app: INestApplication;
let api: Api;
let w: World;
let manager: Session & { membershipId: string };
let staff: Session & { membershipId: string };
const day = addDays(localDate('Asia/Seoul'), -1);
const at = (time: string) => new Date(`${day}T${time}:00+09:00`).toISOString();
const admin = () => api.as(w.contractor.admin, w.contractor.id);
const as = (who: Session) => api.as(who, w.contractor.id);
const ask = (who: Session, start: string, end: string) =>
  as(who)
    .post('/punch-change-requests')
    .send({
      shiftDate: day,
      requestedStart: at(start),
      requestedEnd: at(end),
      reason: 'Forgot to punch.',
    });
const waiting = async (who: Session) =>
  (await as(who).get('/actions').expect(200)).body.items.find(
    (g: { kind: string }) => g.kind === 'shifts.correction',
  );

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  manager = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  staff = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Staff');
  const members = await admin().get('/members').expect(200);
  const m = members.body.items.find(
    (x: { user: { id: string } }) => x.user.id === manager.userId,
  ) as { id: string; version: number };
  await admin()
    .patch(`/members/${m.id}`)
    .set('If-Match', String(m.version))
    .send({ manager: true })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('shift corrections in a store', () => {
  it('wait for the admins, who see them in Actions; managers and staff do not', async () => {
    await ask(staff, '09:00', '18:00').expect(201);
    await ask(manager, '08:00', '17:00').expect(201);
    expect(await waiting(w.contractor.admin)).toMatchObject({ count: 2 });
    expect(await waiting(manager)).toBeUndefined();
    expect(await waiting(staff)).toBeUndefined();
    // Another organization's admin sees none of it.
    const other = await api.as(w.b.admin, w.b.id).get('/actions').expect(200);
    expect(other.body.items.map((g: { kind: string }) => g.kind)).not.toContain(
      'shifts.correction',
    );
  });

  it('a manager cannot decide, not even their own', async () => {
    const mine = await as(manager).get('/punch-change-requests?status=pending').expect(200);
    expect(mine.body.items).toHaveLength(1);
    await as(manager)
      .post(`/punch-change-requests/${mine.body.items[0].id}/decision`)
      .send({ decision: 'approve' })
      .expect(403);
  });

  it('approving puts the hours on the calendar and clears the action', async () => {
    const list = await admin().get('/punch-change-requests?status=pending').expect(200);
    for (const r of list.body.items)
      await admin()
        .post(`/punch-change-requests/${r.id}/decision`)
        .send({ decision: r.employee.id === staff.userId ? 'approve' : 'reject' })
        .expect(200);
    expect(await waiting(w.contractor.admin)).toBeUndefined();
    // The manager plans the week, so reads the team's calendar.
    const cal = await as(manager).get(`/dashboard/shifts?from=${day}&to=${day}`).expect(200);
    const of = (id: string) =>
      cal.body.employees.find((e: { employee: { id: string } }) => e.employee.id === id);
    expect(of(staff.userId).days[0].workedMinutes).toBe(540);
    expect(of(manager.userId).days.flatMap((d: { sessions: unknown[] }) => d.sessions)).toEqual([]);
    expect(of(w.contractor.admin.userId)).toBeUndefined();
  });
});
