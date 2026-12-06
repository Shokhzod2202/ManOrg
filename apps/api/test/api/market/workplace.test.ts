/**
 * Store platform M4: operation manuals, expenses, and staff (shifts and punch cards) working the
 * same for distributors and stores as for a bakery.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let worker: Session;
let distId: string;
let otherAdmin: Session;
let otherId: string;
let manualId: string;
const today = () => localDate('Asia/Seoul');
const dist = () => api.as(admin, distId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Dist Admin');
  otherAdmin = await api.register('Other Admin');
  distId = await api.createOrganization(admin, 'Wholesale', 'distributor');
  otherId = await api.createOrganization(otherAdmin, 'Mart', 'contractor');
  worker = await api.hireEmployee(distId, admin, 'Loader');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('staff at a distributor', () => {
  it('the admin plans shifts and the employee punches in and out', async () => {
    await dist()
      .put('/shifts')
      .send({
        employeeId: worker.userId,
        days: [{ weekday: 1, startTime: '07:00', endTime: '15:00' }],
      })
      .expect(200);
    const me = api.as(worker, distId);
    await me.post('/punch').send({ action: 'start' }).expect(200);
    const card = await me.get('/punch/card').expect(200);
    // Decided 2026-12-06: no bakery output here, so End shift does not wait for it.
    expect(card.body.endNeedsOutput).toBe(false);
    const ended = await me.post('/punch').send({ action: 'end' }).expect(200);
    expect(ended.body.status).toBe('off');
  });
});

describe('operation manuals (M4)', () => {
  it('admins write them, audited', async () => {
    const res = await dist()
      .post('/market/manuals')
      .send({
        title: 'Opening the warehouse',
        category: 'Daily',
        rules: ['Wear safety shoes'],
        steps: [
          { id: 's1', title: 'Alarm', text: 'Turn off the alarm' },
          { id: 's2', text: 'Check the freezer is below -18 °C', timerSeconds: 60 },
        ],
      })
      .expect(201);
    manualId = res.body.id;
    expect(res.body).toMatchObject({ title: 'Opening the warehouse', archived: false, version: 1 });
    expect(res.body.steps).toHaveLength(2);
    const audit = await auditFor(manualId, { organizationId: distId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['operation_manual.create']);
  });

  it('employees read them but cannot write', async () => {
    const me = api.as(worker, distId);
    const list = await me.get('/market/manuals').expect(200);
    expect(list.body.items.map((m: { id: string }) => m.id)).toEqual([manualId]);
    await me.get(`/market/manuals/${manualId}`).expect(200);
    await me.post('/market/manuals').send({ title: 'Mine' }).expect(403);
  });

  it('archiving hides it from the list', async () => {
    await dist()
      .patch(`/market/manuals/${manualId}`)
      .set('If-Match', '1')
      .send({ archived: true })
      .expect(200);
    expect((await dist().get('/market/manuals').expect(200)).body.items).toEqual([]);
    expect((await dist().get('/market/manuals?archived=true').expect(200)).body.items).toHaveLength(
      1,
    );
  });

  it('another organization cannot open it', async () => {
    await api.as(otherAdmin, otherId).get(`/market/manuals/${manualId}`).expect(404);
  });
});

describe('expenses (M4)', () => {
  it('records expenses, totals them by category, and voids without deleting', async () => {
    const fuel = await dist()
      .post('/market/expenses')
      .send({ spentOn: today(), category: 'Fuel', amount: 80000, paidTo: 'GS Caltex' })
      .expect(201);
    await dist()
      .post('/market/expenses')
      .send({ spentOn: today(), category: 'Rent', amount: 1500000 })
      .expect(201);
    await dist()
      .post('/market/expenses')
      .send({ spentOn: today(), category: 'Fuel', amount: 0 })
      .expect(400);
    let list = await dist().get(`/market/expenses?from=${today()}&to=${today()}`).expect(200);
    expect(list.body.total).toBe(1580000);
    expect(list.body.byCategory).toEqual([
      { category: 'Rent', amount: 1500000 },
      { category: 'Fuel', amount: 80000 },
    ]);
    await dist()
      .patch(`/market/expenses/${fuel.body.id}`)
      .set('If-Match', '1')
      .send({ voided: true })
      .expect(200);
    list = await dist().get(`/market/expenses?from=${today()}&to=${today()}`).expect(200);
    expect(list.body.total).toBe(1500000);
    expect(list.body.items).toHaveLength(2);
    const audit = await auditFor(fuel.body.id, { organizationId: distId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['expense.create', 'expense.void']);
  });

  it('are for admins only', async () => {
    await api.as(worker, distId).get(`/market/expenses?from=${today()}&to=${today()}`).expect(403);
  });
});
