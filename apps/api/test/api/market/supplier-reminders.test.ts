/**
 * Decided 2026-12-29 (owner, issue 167): a store's own reminders about one supplier, Manual or
 * connected: to order, to pay when something is owed, to ask for a missing tax invoice.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate, weekdayOfDate, zonedToUtc } from '../../../src/common/time';
import { SupplierRemindersService } from '../../../src/market/supplier-reminders.service';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';
import { buildWorld, type World } from '../../helpers/world';

const TZ = 'Asia/Seoul';
let app: INestApplication;
let api: Api;
let w: World;
let reminders: SupplierRemindersService;
let manager: Session & { membershipId: string };
let manualId: string;
let itemId: string;
const store = () => api.as(w.contractor.admin, w.contractor.id);
const today = localDate(TZ);
const at = (date: string, time: string) => zonedToUtc(date, time, TZ);
const path = (kind = 'manual', id = manualId) => `/market/supplier-reminders/${kind}/${id}`;
const body = (more: Record<string, unknown> = {}) => ({
  version: 0,
  time: '09:30',
  order: { on: false, weekdays: [] },
  pay: { on: false, day: 25 },
  taxInvoice: { on: false, day: 5 },
  ...more,
});
/** The 5th of the month after a date's month. */
const nextFifth = (date: string) => `${addDays(`${date.slice(0, 7)}-28`, 4).slice(0, 7)}-05`;
const told = async (type: string, who: Session = w.contractor.admin) =>
  (
    await asOwner({ organizationId: w.contractor.id, userId: who.userId }, (tx) =>
      tx.notification.findMany({
        where: { userId: who.userId, type },
        orderBy: { createdAt: 'asc' },
      }),
    )
  ).map((n) => n.payload as Record<string, unknown>);
const save = async (kind: string, id: string, more: Record<string, unknown>) => {
  const now = await store().get(path(kind, id)).expect(200);
  return store()
    .put(path(kind, id))
    .send(body({ version: now.body.version, ...more }))
    .expect(200);
};

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  reminders = app.get(SupplierRemindersService);
  w = await buildWorld(api);
  manager = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  await asOwner({ organizationId: w.contractor.id, userId: w.contractor.admin.userId }, (tx) =>
    tx.membership.updateMany({ where: { userId: manager.userId }, data: { manager: true } }),
  );
  const s = await store().post('/market/custom-suppliers').send({ name: 'KB Halal' }).expect(201);
  manualId = s.body.id;
  const p = await store().post('/market/products').send({ name: 'Rice' }).expect(201);
  const i = await store()
    .post(`/market/custom-suppliers/${manualId}/items`)
    .send({ productId: p.body.id })
    .expect(201);
  itemId = i.body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('saving a supplier’s reminders', () => {
  it('starts with everything off, for both kinds of supplier', async () => {
    for (const [kind, id] of [
      ['manual', manualId],
      ['connected', w.a.id],
    ] as const)
      expect((await store().get(path(kind, id)).expect(200)).body).toEqual({
        supplierKind: kind,
        supplierId: id,
        version: 0,
        time: '09:00',
        order: { on: false, weekdays: [] },
        pay: { on: false, day: 25 },
        taxInvoice: { on: false, day: 5 },
        usualWeekday: null,
      });
  });

  it('saves them with the version, and writes the audit row', async () => {
    const first = await store()
      .put(path())
      .send(body({ order: { on: true, weekdays: [3, 1, 3] } }))
      .expect(200);
    expect(first.body).toMatchObject({ version: 1, order: { on: true, weekdays: [1, 3] } });
    await store().put(path()).send(body()).expect(409);
    await store()
      .put(path())
      .send(body({ version: 1 }))
      .expect(200);
    const ctx = { organizationId: w.contractor.id, userId: w.contractor.admin.userId };
    const row = await asOwner(ctx, (tx) => tx.supplierReminder.findFirstOrThrow());
    const rows = await auditFor(row.id, ctx);
    expect(rows).toHaveLength(2);
    expect(rows.at(-1)).toMatchObject({
      before: { order: { on: true, weekdays: [1, 3] } },
      after: { supplierId: manualId, order: { on: false } },
    });
  });

  it('refuses what cannot be a reminder', async () => {
    for (const bad of [
      { order: { on: true, weekdays: [] } },
      { order: { on: true, weekdays: [7] } },
      { pay: { on: true, day: 32 } },
      { time: '9am' },
    ])
      await store()
        .put(path())
        .send(body({ version: 2, ...bad }))
        .expect(400);
    await store().get(`/market/supplier-reminders/other/${manualId}`).expect(400);
  });

  it('is for the store’s admins and its own suppliers', async () => {
    await api.as(manager, w.contractor.id).get(path()).expect(403);
    await api.as(manager, w.contractor.id).put(path()).send(body()).expect(403);
    await api.as(w.a.admin, w.a.id).get(path()).expect(403);
    await store().get(path('connected', w.b.id)).expect(404);
    await store().get(path('manual', w.a.id)).expect(404);
  });
});

describe('the reminder to order', () => {
  it('goes out once, at its time and on its day, to admins and Managers', async () => {
    await save('manual', manualId, { order: { on: true, weekdays: [weekdayOfDate(today)] } });
    expect(await reminders.runDue(at(today, '09:29'))).toBe(0);
    expect(await reminders.runDue(at(addDays(today, 1), '10:00'))).toBe(0);
    expect(await reminders.runDue(at(today, '09:31'))).toBe(1);
    expect(await reminders.runDue(at(today, '09:36'))).toBe(0);
    for (const who of [w.contractor.admin, manager])
      expect(await told('order.reminder', who)).toEqual([
        { supplierKind: 'manual', supplierId: manualId, supplierName: 'KB Halal' },
      ]);
  });

  it('is not sent on a day an order was already placed', async () => {
    await store()
      .post(`/market/custom-suppliers/${manualId}/orders`)
      .send({ pickupOn: addDays(today, 1), lines: [{ itemId, quantity: 1, unit: 'box' }] })
      .expect(201);
    await asOwner({ organizationId: w.contractor.id, userId: w.contractor.admin.userId }, (tx) =>
      tx.supplierReminder.updateMany({ data: { orderSentOn: null } }),
    );
    expect(await reminders.runDue(at(today, '23:59'))).toBe(0);
  });

  it('offers the weekday the store usually orders on, from two orders', async () => {
    expect((await store().get(path()).expect(200)).body.usualWeekday).toBeNull();
    await store()
      .post(`/market/custom-suppliers/${manualId}/orders`)
      .send({ pickupOn: addDays(today, 2), lines: [{ itemId, quantity: 1, unit: 'box' }] })
      .expect(201);
    expect((await store().get(path()).expect(200)).body.usualWeekday).toBe(weekdayOfDate(today));
  });
});

describe('the reminder to pay', () => {
  it('is sent only when something is owed, and a day the month lacks means its last', async () => {
    await save('manual', manualId, { pay: { on: true, day: 31 } });
    // Nothing is kept for this supplier yet, so nothing is known to be owed.
    expect(await reminders.runDue(at('2027-02-28', '10:00'))).toBe(0);
    await store()
      .put(`/market/custom-suppliers/${manualId}/finance/start`)
      .set('If-Match', '1')
      .send({ startedOn: addDays(today, -60), openingBalance: 500_000 })
      .expect(200);
    await store()
      .post(`/market/custom-suppliers/${manualId}/payments`)
      .field('amount', '150000')
      .field('paidOn', addDays(today, -5))
      .expect(201);
    expect(await reminders.runDue(at('2027-02-27', '10:00'))).toBe(0);
    expect(await reminders.runDue(at('2027-02-28', '10:00'))).toBe(1);
    expect(await told('payment.own_reminder')).toEqual([
      { supplierKind: 'manual', supplierId: manualId, supplierName: 'KB Halal', due: 350_000 },
    ]);
    // Money is not for the Manager.
    expect(await told('payment.own_reminder', manager)).toEqual([]);
  });

  it('reads a connected supplier’s own books', async () => {
    await save('connected', w.a.id, { pay: { on: true, day: 10 } });
    expect(await reminders.runDue(at('2027-03-10', '10:00'))).toBe(0);
    await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
      tx.delivery.create({
        data: {
          organizationId: w.a.id,
          contractorOrgId: w.contractor.id,
          deliveryDate: new Date(`${addDays(today, -5)}T00:00:00Z`),
          status: 'completed',
          totalValue: 80_000,
        },
      }),
    );
    expect(await reminders.runDue(at('2027-03-10', '10:00'))).toBe(1);
    expect((await told('payment.own_reminder')).at(-1)).toMatchObject({
      supplierKind: 'connected',
      supplierId: w.a.id,
      due: 80_000,
    });
  });
});

describe('the reminder to ask for a tax invoice', () => {
  it('is sent when last month had goods or payments and no invoice', async () => {
    for (const [kind, id] of [
      ['manual', manualId],
      ['connected', w.a.id],
    ] as const)
      await save(kind, id, { taxInvoice: { on: true, day: 5 } });
    const paidOn = addDays(today, -5);
    const fifth = nextFifth(paidOn);
    // Filed for the Manual one, so only the connected one is missing.
    await store()
      .post('/market/tax-invoices')
      .field('supplierKind', 'manual')
      .field('supplierId', manualId)
      .field('issuedOn', paidOn)
      .field('supplyAmount', '100000')
      .field('vat', '10000')
      .expect(201);
    expect(await reminders.runDue(at(fifth, '10:00'))).toBe(1);
    expect(await told('payment.tax_invoice_missing')).toEqual([
      expect.objectContaining({ supplierId: w.a.id, month: paidOn.slice(0, 7) }),
    ]);
    // Two months later nothing came or was paid the month before.
    expect(await reminders.runDue(at(nextFifth(nextFifth(fifth)), '10:00'))).toBe(0);
  });

  it('stops for a supplier that is archived or disconnected', async () => {
    await save('manual', manualId, { pay: { on: true, day: 15 } });
    const s = await store().get(`/market/custom-suppliers/${manualId}`).expect(200);
    await store()
      .patch(`/market/custom-suppliers/${manualId}`)
      .set('If-Match', String(s.body.version))
      .send({ archived: true })
      .expect(200);
    expect(await reminders.runDue(at('2027-04-15', '10:00'))).toBe(0);
  });
});
