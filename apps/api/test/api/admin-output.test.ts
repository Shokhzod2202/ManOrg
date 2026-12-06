import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createProduct, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/** Decided 2026-12-06: admins log output for any employee and correct any line, marked as theirs. */
let app: INestApplication;
let api: Api;
let w: World;
let joon: Session;
let pilaf: string;
let team: string;
const today = () => localDate('Asia/Seoul');

type Line = { productId: string; quantity: number; enteredBy: { id: string; name: string } | null };
type Day = {
  personal: Line[];
  team: (Line & { team: { id: string }; creditedQuantity: number })[];
  creditedQuantity: number;
  expectedMinutes: number;
};

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  joon = await api.hireEmployee(w.a.id, w.a.admin, 'Joon');
  pilaf = await createProduct(api, w.a.admin, w.a.id, w.a.ingredientId, 'Pilaf');
  for (const person of [w.a.employee, joon]) {
    await api
      .as(w.a.admin, w.a.id)
      .put(`/employees/${person.userId}/products`)
      .send({ productIds: person === joon ? [pilaf] : [w.a.productId, pilaf] })
      .expect(200);
  }
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

async function dayOf(who: Session, date: string): Promise<Day> {
  const res = await api
    .as(w.a.admin, w.a.id)
    .get(`/output?from=${date}&to=${date}&employee_id=${who.userId}`)
    .expect(200);
  return res.body.days[0];
}

describe('admins correct what an employee logged', () => {
  it('marks the lines the admin changed, keeps the rest as the employee’s', async () => {
    await api
      .as(w.a.employee, w.a.id)
      .put(`/output/${today()}`)
      .send({ lines: [{ productId: w.a.productId, quantity: 20 }] })
      .expect(200);
    const before = await dayOf(w.a.employee, today());
    expect(before.personal[0]).toMatchObject({ quantity: 20, enteredBy: null });

    const res = await api
      .as(w.a.admin, w.a.id)
      .put(`/output/${today()}?employee_id=${w.a.employee.userId}`)
      .send({
        lines: [
          { productId: w.a.productId, quantity: 25 },
          { productId: pilaf, quantity: 5 },
        ],
      })
      .expect(200);
    const byProduct = new Map(res.body.personal.map((l: Line) => [l.productId, l]));
    expect(byProduct.get(w.a.productId)).toMatchObject({
      quantity: 25,
      enteredBy: { id: w.a.admin.userId },
    });
    expect(byProduct.get(pilaf)).toMatchObject({
      quantity: 5,
      enteredBy: { id: w.a.admin.userId },
    });
    // Totals and expected time follow the corrected numbers.
    expect(res.body.creditedQuantity).toBe(30);
    expect(res.body.expectedMinutes).toBeGreaterThan(before.expectedMinutes);

    const audit = await auditFor(w.a.employee.userId, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    const set = audit.filter((a) => a.action === 'output.set').at(-1)!;
    expect(set.actorId).toBe(w.a.admin.userId);
    expect(JSON.stringify(set.before)).toContain('"quantity":20');
    expect(JSON.stringify(set.after)).toContain('"quantity":25');
  });

  it('keeps the admin mark when the employee saves the same number again', async () => {
    await api
      .as(w.a.employee, w.a.id)
      .put(`/output/${today()}`)
      .send({
        lines: [
          { productId: w.a.productId, quantity: 25 },
          { productId: pilaf, quantity: 8 },
        ],
      })
      .expect(200);
    const day = await dayOf(w.a.employee, today());
    const byProduct = new Map(day.personal.map((l) => [l.productId, l]));
    expect(byProduct.get(w.a.productId)?.enteredBy?.id).toBe(w.a.admin.userId);
    expect(byProduct.get(pilaf)).toMatchObject({ quantity: 8, enteredBy: null });
  });

  it('logs a day the employee never logged, on any past day', async () => {
    const old = addDays(today(), -5);
    const res = await api
      .as(w.a.admin, w.a.id)
      .put(`/output/${old}?employee_id=${w.a.employee.userId}`)
      .send({ lines: [{ productId: pilaf, quantity: 40 }], cleaningMinutes: 15 })
      .expect(200);
    expect(res.body).toMatchObject({ cleaningMinutes: 15, creditedQuantity: 40 });
    expect(res.body.personal[0].enteredBy.id).toBe(w.a.admin.userId);
    const latest = await api.as(w.a.admin, w.a.id).get('/dashboard/output-latest').expect(200);
    expect(
      latest.body.employees.find(
        (e: { employee: { id: string } }) => e.employee.id === w.a.employee.userId,
      ).date,
    ).toBe(today());
  });

  it('refuses an employee of another bakery', async () => {
    const res = await api
      .as(w.b.admin, w.b.id)
      .put(`/output/${today()}?employee_id=${w.a.employee.userId}`)
      .send({ lines: [] });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});

describe('admins correct team lines', () => {
  it('lists the employee’s teams, private ones too, for admins only', async () => {
    const res = await api
      .as(w.a.employee, w.a.id)
      .post('/teams')
      .send({ name: 'Ovens', memberIds: [joon.userId] })
      .expect(201);
    team = res.body.id;
    const theirs = await api
      .as(w.a.admin, w.a.id)
      .get(`/teams?employee_id=${w.a.employee.userId}`)
      .expect(200);
    expect(theirs.body.items.map((t: { id: string }) => t.id)).toContain(team);
    // Without employee_id the admin still sees shared teams only.
    const own = await api.as(w.a.admin, w.a.id).get('/teams').expect(200);
    expect(own.body.items.map((t: { id: string }) => t.id)).not.toContain(team);
    await api.as(joon, w.a.id).get(`/teams?employee_id=${w.a.employee.userId}`).expect(403);
  });

  it('changes a team line on the logger’s day; every member sees the new share', async () => {
    const day = addDays(today(), -1);
    await api
      .as(w.a.employee, w.a.id)
      .put(`/output/${day}`)
      .send({ lines: [{ productId: pilaf, quantity: 10, teamId: team }] })
      .expect(200);
    await api
      .as(w.a.admin, w.a.id)
      .put(`/output/${day}?employee_id=${w.a.employee.userId}`)
      .send({ lines: [{ productId: pilaf, quantity: 14, teamId: team }] })
      .expect(200);
    const joonDay = await dayOf(joon, day);
    expect(joonDay.team[0]).toMatchObject({
      quantity: 14,
      creditedQuantity: 7,
      enteredBy: { id: w.a.admin.userId },
    });
    expect(joonDay.creditedQuantity).toBe(7);
  });

  it('does not open a teammate question when the admin logs the same team line again', async () => {
    const day = addDays(today(), -1);
    const res = await api
      .as(w.a.admin, w.a.id)
      .put(`/output/${day}?employee_id=${joon.userId}`)
      .send({ lines: [{ productId: pilaf, quantity: 20, teamId: team }] })
      .expect(200);
    expect(res.body.notices[0]).toMatchObject({ kind: 'already_logged', asked: false });
    const asked = await api.as(w.a.employee, w.a.id).get('/output/disputes').expect(200);
    expect(asked.body.items).toEqual([]);
  });
});
