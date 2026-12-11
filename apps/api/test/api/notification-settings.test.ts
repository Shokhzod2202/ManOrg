import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotificationsService } from '../../src/notifications/notifications.service';
import { Api, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-10 (owner): each organization chooses who gets which notification (admins,
 * employees, named people) and where (in the app, on Telegram). Types with no rule go out as
 * they always did; money never goes to employees.
 */
let app: INestApplication;
let api: Api;
let w: World;
let notices: NotificationsService;

const off = { app: false, telegram: false };
const on = { app: true, telegram: true };

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  notices = app.get(NotificationsService);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

/** Sends one notice as `from` (the caller's organization) and returns who got what. */
async function send(type: string, to: string[], from = w.a.id, key = `${type}-${Math.random()}`) {
  await asOwner({ organizationId: from, userId: w.contractor.admin.userId }, (tx) =>
    notices.notify(tx, { organizationId: w.a.id, userIds: to, type, payload: {}, dedupeKey: key }),
  );
  // Notices are readable only by their own person.
  const rows = [];
  for (const userId of [w.a.admin.userId, w.a.employee.userId])
    rows.push(
      ...(await asOwner({ organizationId: w.a.id, userId }, (tx) =>
        tx.notification.findMany({ where: { dedupeKey: key, userId } }),
      )),
    );
  return new Map(
    rows.map((r) => [r.userId, { app: r.inApp, telegram: r.telegramSentAt === null }]),
  );
}

describe('GET/PUT /notification-settings', () => {
  it('needs a signed-in admin of the organization', async () => {
    await api.http.get('/api/v1/notification-settings').expect(401);
    await api.as(w.a.employee, w.a.id).get('/notification-settings').expect(403);
    await api.as(w.b.admin, w.a.id).get('/notification-settings').expect(404);
  });

  it('lists the types of this organization with how they go out today', async () => {
    const r = await api.as(w.a.admin, w.a.id).get('/notification-settings').expect(200);
    expect(r.body.version).toBe(0);
    const placed = r.body.types.find((t: { type: string }) => t.type === 'order.placed');
    expect(placed).toMatchObject({ custom: false, employees: true });
    expect(placed.rule).toEqual({ admin: on, employee: off, people: [] });
    // A store's own notices are not a bakery's.
    expect(r.body.types.some((t: { type: string }) => t.type === 'payment.requested')).toBe(false);
    expect(r.body.people.map((p: { role: string }) => p.role).sort()).toEqual([
      'admin',
      'employee',
    ]);
  });

  it('rejects money for employees, unknown types and people from elsewhere', async () => {
    const put = (rules: object) =>
      api.as(w.a.admin, w.a.id).put('/notification-settings').send({ version: 0, rules });
    const bad = await put({
      'payment.submitted': { admin: on, employee: { app: true, telegram: false }, people: [] },
    }).expect(400);
    expect(JSON.stringify(bad.body)).toContain('only admins');
    await put({ 'payment.requested': { admin: on, employee: off, people: [] } }).expect(400);
    await put({
      'order.placed': { admin: on, employee: off, people: [w.b.admin.userId] },
    }).expect(400);
    await put({ 'order.placed': { admin: on, employee: off }, extra: 1 }).expect(400);
  });

  it('saves with the version, audits, and refuses a stale version', async () => {
    const r = await api
      .as(w.a.admin, w.a.id)
      .put('/notification-settings')
      .send({
        version: 0,
        rules: {
          'order.placed': { admin: { app: true, telegram: false }, employee: on, people: [] },
          'payment.submitted': { admin: off, employee: off, people: [w.a.admin.userId] },
          'task.completed': { admin: { app: false, telegram: true }, employee: off, people: [] },
        },
      })
      .expect(200);
    expect(r.body.version).toBe(1);
    expect(r.body.types.find((t: { type: string }) => t.type === 'order.placed').custom).toBe(true);
    await api
      .as(w.a.admin, w.a.id)
      .put('/notification-settings')
      .send({ version: 0, rules: {} })
      .expect(409);
    const audit = await asOwner({ organizationId: w.a.id, userId: null }, (tx) =>
      tx.auditLog.findFirst({ where: { action: 'notification_settings.update' } }),
    );
    expect(audit?.actorId).toBe(w.a.admin.userId);
    // Another organization's settings are untouched.
    const b = await api.as(w.b.admin, w.b.id).get('/notification-settings').expect(200);
    expect(b.body.version).toBe(0);
  });
});

describe('sending by the rules', () => {
  it('adds employees and keeps Telegram off when asked, even from another organization', async () => {
    const got = await send('order.placed', [w.a.admin.userId], w.contractor.id);
    expect(got.get(w.a.admin.userId)).toEqual({ app: true, telegram: false });
    expect(got.get(w.a.employee.userId)).toEqual(on);
  });

  it('sends to named admins only when the roles are off', async () => {
    const got = await send('payment.submitted', [w.a.admin.userId]);
    expect(got.get(w.a.admin.userId)).toEqual(on);
    expect(got.has(w.a.employee.userId)).toBe(false);
  });

  it('hides a notice from the inbox but still sends it on Telegram', async () => {
    const got = await send('task.completed', [w.a.admin.userId]);
    expect(got.get(w.a.admin.userId)).toEqual({ app: false, telegram: true });
    const inbox = await api.as(w.a.admin).get('/notifications').expect(200);
    expect(inbox.body.items.some((n: { type: string }) => n.type === 'task.completed')).toBe(false);
  });

  it('sends types with no rule as before', async () => {
    const got = await send('order.change_requested', [w.a.admin.userId]);
    expect([...got.keys()]).toEqual([w.a.admin.userId]);
    expect(got.get(w.a.admin.userId)).toEqual(on);
  });

  it("follows the store's own rules for a supplier's notice to the store", async () => {
    await api
      .as(w.contractor.admin, w.contractor.id)
      .put('/notification-settings')
      .send({
        version: 0,
        rules: {
          'delivery.completed': {
            admin: { app: true, telegram: false },
            employee: off,
            people: [],
          },
        },
      })
      .expect(200);
    const key = `dc-${Math.random()}`;
    await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
      notices.notify(tx, {
        organizationId: w.a.id,
        audienceOrgId: w.contractor.id,
        userIds: [w.contractor.admin.userId],
        type: 'delivery.completed',
        payload: {},
        dedupeKey: key,
      }),
    );
    const row = await asOwner({ organizationId: w.a.id, userId: w.contractor.admin.userId }, (tx) =>
      tx.notification.findFirst({ where: { dedupeKey: key } }),
    );
    // Kept in the supplier's organization, as before; Telegram off by the store's rule.
    expect(row).toMatchObject({ organizationId: w.a.id, inApp: true });
    expect(row?.telegramSentAt).not.toBeNull();
  });
});
