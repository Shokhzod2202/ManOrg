import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDate } from '../../src/common/time';
import { Api, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-30: on Shifts, employees see everyone's punches when Employee access allows it
 * ("All employees' shifts"), else only their own.
 */
let app: INestApplication;
let api: Api;
let w: World;
const day = () => localDate('Asia/Seoul');

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  await api.hireEmployee(w.a.id, w.a.admin, 'Second Baker');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

const mine = () =>
  api.as(w.a.employee, w.a.id).get(`/dashboard/me?from=${day()}&to=${day()}&all=true`).expect(200);

describe('Shifts for employees', () => {
  it('shows everyone when the organization allows it', async () => {
    const res = await mine();
    expect(res.body.scope).toBe('all');
    expect(res.body.employees.length).toBeGreaterThanOrEqual(2);
  });

  it('shows only their own when it is switched off, and without all=true', async () => {
    const before = await api.as(w.a.admin, w.a.id).get('/organization/employee-access').expect(200);
    await api
      .as(w.a.admin, w.a.id)
      .put('/organization/employee-access')
      .set('If-Match', String(before.body.version))
      .send({ allShifts: false })
      .expect(200);
    const res = await mine();
    expect(res.body.scope).toBe('own');
    expect(res.body.employees.map((e: { employee: { id: string } }) => e.employee.id)).toEqual([
      w.a.employee.userId,
    ]);
    const plain = await api
      .as(w.a.employee, w.a.id)
      .get(`/dashboard/me?from=${day()}&to=${day()}`)
      .expect(200);
    expect(plain.body.scope).toBe('own');
  });
});
