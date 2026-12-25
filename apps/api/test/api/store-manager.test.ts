import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { MailService } from '../../src/mail/mail.service';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-26 (owner): stores have a Manager besides Admin and staff. A manager logs their
 * own hours and does an admin's work except organization management, payments, people, approving or
 * editing punches, expenses and sales reports. Store admins log no hours.
 */
let app: INestApplication;
let api: Api;
let w: World;
let manager: Session & { membershipId: string };
let staff: Session & { membershipId: string };
const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
const admin = () => api.as(w.contractor.admin, w.contractor.id);
const mgr = () => api.as(manager, w.contractor.id);

async function member(userId: string) {
  const res = await admin().get('/members').expect(200);
  return res.body.items.find((m: { user: { id: string } }) => m.user.id === userId) as {
    id: string;
    role: string;
    manager: boolean;
    worksShifts: boolean;
    version: number;
  };
}
async function patchMember(userId: string, body: object, as = w.contractor.admin) {
  const m = await member(userId);
  return api
    .as(as, w.contractor.id)
    .patch(`/members/${m.id}`)
    .set('If-Match', String(m.version))
    .send(body);
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  manager = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Manager');
  staff = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Store Staff');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('making someone a manager', () => {
  it('is done by an admin, audited, and shows on both sides', async () => {
    await mgr().get('/orders?from=2026-01-01&to=2026-01-02').expect(403);
    const res = await patchMember(manager.userId, { manager: true });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: 'employee', manager: true, worksShifts: true });
    const me = await api.as(manager).get('/me').expect(200);
    expect(me.body.memberships[0]).toMatchObject({
      role: 'employee',
      manager: true,
      worksShifts: true,
    });
    const audit = await auditFor(manager.membershipId, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.find((a) => a.action === 'membership.role_change')).toMatchObject({
      before: { manager: false },
      after: { manager: true, role: 'employee' },
    });
  });

  it('is only for stores, and not for admins', async () => {
    const list = await api.as(w.a.admin, w.a.id).get('/members').expect(200);
    const baker = list.body.items.find(
      (m: { user: { id: string } }) => m.user.id === w.a.employee.userId,
    );
    const bakery = await api
      .as(w.a.admin, w.a.id)
      .patch(`/members/${baker.id}`)
      .set('If-Match', String(baker.version))
      .send({ manager: true })
      .expect(422);
    expect(bakery.body.error.code).toBe('MANAGER_STORES_ONLY');
    const both = await patchMember(staff.userId, { role: 'admin', manager: true });
    expect(both.body.error.code).toBe('MANAGER_IS_NOT_ADMIN');
    const bad = await patchMember(staff.userId, { manager: 'yes' });
    expect(bad.status).toBe(400);
  });

  it('a mark left on a bakery membership opens nothing', async () => {
    await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
      tx.membership.updateMany({ where: { userId: w.a.employee.userId }, data: { manager: true } }),
    );
    await api.as(w.a.employee, w.a.id).get('/members').expect(403);
    const me = await api.as(w.a.employee).get('/me').expect(200);
    expect(me.body.memberships[0].manager).toBe(false);
  });

  it('becoming an admin and staff again clears it', async () => {
    await patchMember(staff.userId, { manager: true });
    const up = await patchMember(staff.userId, { role: 'admin' });
    expect(up.body).toMatchObject({ role: 'admin', manager: false, worksShifts: false });
    const down = await patchMember(staff.userId, { role: 'employee' });
    expect(down.body).toMatchObject({ role: 'employee', manager: false });
    // An admin becomes a manager in one step.
    await patchMember(staff.userId, { role: 'admin' });
    const step = await patchMember(staff.userId, { role: 'employee', manager: true });
    expect(step.body).toMatchObject({ role: 'employee', manager: true });
    await patchMember(staff.userId, { manager: false });
  });

  it('an emailed invite brings someone in as a manager', async () => {
    const email = `manager.${Date.now()}@test.local`;
    const sent = await admin()
      .post('/members/invite')
      .send({ email, role: 'employee', manager: true })
      .expect(201);
    expect(sent.body.invite).toMatchObject({ role: 'employee', manager: true });
    const mail = app.get(MailService).outbox.at(-1)!;
    expect(mail.text).toContain('a manager');
    const token = /invite=([\w-]+)/.exec(mail.text)![1];
    const reg = await api.http
      .post('/api/v1/auth/register')
      .send({ name: 'Invited Manager', email, password: 'Password123!' })
      .expect(201);
    const person = { accessToken: reg.body.tokens.accessToken } as Session;
    await api
      .as(person)
      .post(`/organizations/${w.contractor.id}/invites/accept`)
      .send({ token })
      .expect(200);
    const me = await api.as(person).get('/me').expect(200);
    expect(me.body.memberships[0]).toMatchObject({ role: 'employee', manager: true });
  });
});

describe('what a manager may do', () => {
  const today = day(0);
  const open: [string, string][] = [
    ['orders', `/orders?from=${today}&to=${day(7)}`],
    ['deliveries', `/deliveries?from=${day(-7)}&to=${today}`],
    ['suppliers', '/market/suppliers'],
    ['own suppliers', '/market/custom-suppliers'],
    ['find suppliers', '/market/directory?limit=5'],
    ['order drafts', '/market/order-drafts'],
    ['items', '/market/products?limit=5'],
    ['stock', '/market/stock'],
    ['stock settings', '/market/stock/settings'],
    ['stock counts', '/market/stock/counts?status=pending'],
    ['manuals', '/market/manuals'],
    ['supplier chats', '/market/chats'],
    ['week plan', '/shifts'],
    ['who is in', `/dashboard/shifts?from=${today}&to=${today}`],
    ['own punch card', '/punch/card'],
    ['own hours', '/work-hours'],
    ['tasks', '/tasks'],
    ['actions', '/actions'],
    ['transfers', '/checkout/transfers'],
    ['clients', '/checkout/clients'],
    ['client chats', '/checkout/chats'],
    ['client menu', '/checkout/menu'],
    ['app prices', '/checkout/app-prices'],
    ['unknown barcodes', '/checkout/unregistered-scans'],
  ];
  it.each(open)('reads %s', async (_name, path) => {
    await mgr().get(path).expect(200);
  });

  const closed: [string, string][] = [
    ['payments', '/payments'],
    ['what is owed', `/finance/summary?provider_id=`],
    ['payment history', `/finance/history?from=${today}&to=${today}&provider_id=`],
    ['sales reports', '/market/sales/report?period=week'],
    ['expenses', '/market/expenses'],
    ['invites', '/members/invites'],
    ['removed people', '/members?status=removed'],
    ['applications', '/applications'],
    ['notification settings', '/notification-settings'],
    ['employee access', '/organization/employee-access'],
    ['AI keys', '/agent-keys'],
    ['documents', '/market/documents'],
    ['bank account', '/checkout/settings'],
    ['bank SMS', '/checkout/bank-sms'],
    ['transfer history', `/checkout/bank-sms/history?day=${today}`],
    ['refund requests', '/checkout/refund-requests'],
    ['coupon offers', '/checkout/coupon-offers'],
    ['hourly pay', '/hourly-rates'],
  ];
  it.each(closed)('is refused %s', async (_name, path) => {
    const url = path.endsWith('provider_id=') ? path + w.a.id : path;
    // The admin gets past the check, so 403 is about the role and not the address.
    expect((await admin().get(url)).status).not.toBe(403);
    await mgr().get(url).expect(403);
  });

  it('reads the store’s name and location like any staff, but cannot change them', async () => {
    const profile = await mgr().get('/market/profile').expect(200);
    await mgr()
      .patch('/market/profile')
      .set('If-Match', String(profile.body.version))
      .send({ phone: '02-000-0000' })
      .expect(403);
    const location = await mgr().get('/organization/location').expect(200);
    await mgr()
      .put('/organization/location')
      .set('If-Match', String(location.body.version))
      .send({ punchNeedsLocation: false })
      .expect(403);
  });

  it('orders from a supplier and sees invoices without what was paid', async () => {
    await mgr()
      .post('/orders')
      .send({
        providerId: w.a.id,
        deliveryDate: day(2),
        lines: [{ productId: w.a.productId, quantity: 4 }],
      })
      .expect(201);
    const date = day(-3);
    await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
      tx.order.create({
        data: {
          organizationId: w.a.id,
          contractorOrgId: w.contractor.id,
          deliveryDate: new Date(`${date}T00:00:00Z`),
          placedById: w.contractor.admin.userId,
          lines: {
            create: [{ productId: w.a.productId, productName: 'Alpha Bread', quantity: 5 }],
          },
        },
      }),
    );
    const seller = api.as(w.a.admin, w.a.id);
    const saved = await seller
      .put(`/deliveries/${w.contractor.id}/${date}`)
      .send({ lines: [{ productId: w.a.productId, deliveredQuantity: 5 }] })
      .expect(200);
    await seller.post(`/deliveries/${saved.body.id}/complete`).expect(200);

    const range = `provider_id=${w.a.id}&from=${date}&to=${date}`;
    const theirs = await mgr().get(`/finance/deliveries?${range}`).expect(200);
    const full = await admin().get(`/finance/deliveries?${range}`).expect(200);
    expect(theirs.body.items).toHaveLength(1);
    expect(theirs.body.items[0]).toEqual({
      ...full.body.items[0],
      paidValue: null,
      remainingValue: null,
    });
    expect(typeof full.body.items[0].remainingValue).toBe('number');
    await mgr()
      .get(`/finance/deliveries/${saved.body.id}/invoice.pdf?provider_id=${w.a.id}`)
      .expect(200);
    const delivery = await mgr().get(`/deliveries/${saved.body.id}`).expect(200);
    expect(delivery.body.lines[0]).toHaveProperty('lineValue');
    expect(delivery.body).toHaveProperty('totalValue');
    expect(delivery.body).not.toHaveProperty('paidValue');
    expect(delivery.body).not.toHaveProperty('remainingValue');
    // Staff still see none of it.
    await api.as(staff, w.contractor.id).get(`/finance/deliveries?${range}`).expect(403);
  });

  it('gives out tasks from a list of names without email addresses', async () => {
    const list = await mgr().get('/members').expect(200);
    expect(list.body.items.length).toBeGreaterThan(2);
    for (const m of list.body.items) expect(m.user.email).toBeNull();
    await mgr()
      .post('/tasks')
      .send({ title: 'Fill the fridge', assigneeId: staff.userId, dueDate: today })
      .expect(201);
    await api.as(staff, w.contractor.id).get('/members').expect(403);
  });

  it('cannot change people, not even their own role', async () => {
    const m = await member(manager.userId);
    for (const body of [{ role: 'admin' }, { manager: false }, { title: 'Boss' }])
      await mgr()
        .patch(`/members/${m.id}`)
        .set('If-Match', String(m.version))
        .send(body)
        .expect(403);
    await mgr()
      .post('/members/invite')
      .send({ email: 'x@test.local', role: 'employee' })
      .expect(403);
  });
});

describe('hours in a store', () => {
  it('a manager starts, pauses, resumes and ends, and plans the week', async () => {
    for (const action of ['start', 'pause', 'resume', 'end'])
      await mgr().post('/punch').send({ action }).expect(200);
    await mgr()
      .put('/shifts')
      .send({
        employeeId: staff.userId,
        days: [{ weekday: 1, startTime: '09:00', endTime: '18:00' }],
      })
      .expect(200);
    const plans = await admin().get('/shifts').expect(200);
    const ids = plans.body.items.map((i: { employee: { id: string } }) => i.employee.id);
    expect(ids).toContain(manager.userId);
    expect(ids).not.toContain(w.contractor.admin.userId);
  });

  it('a manager cannot touch punches or read others’ history, but asks for a correction', async () => {
    const history = await mgr()
      .get(`/punch?from=${day(-1)}&to=${day(1)}`)
      .expect(200);
    const event = history.body.days
      .flatMap((d: { sessions: { events: { id: string }[] }[] }) => d.sessions)
      .flatMap((s: { events: { id: string }[] }) => s.events)[0];
    await mgr()
      .patch(`/punch/${event.id}`)
      .send({ occurredAt: new Date().toISOString() })
      .expect(403);
    await mgr().delete(`/punch/${event.id}`).expect(403);
    await mgr()
      .get(`/punch?employee_id=${staff.userId}&from=${day(-1)}&to=${day(1)}`)
      .expect(403);
    await mgr().get(`/work-hours?employee_id=${staff.userId}`).expect(403);
    await mgr().post(`/punch-change-requests/${event.id}/decision`).send({}).expect(403);
  });

  it('store admins have no punch card, and cannot be switched to work shifts', async () => {
    await admin().get('/punch/card').expect(403);
    const res = await patchMember(w.contractor.admin.userId, { worksShifts: true });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('STORE_ADMINS_LOG_NO_HOURS');
    // Switched on before this decision: it no longer counts, and nothing was deleted.
    await asOwner({ organizationId: w.contractor.id, userId: w.contractor.admin.userId }, (tx) =>
      tx.membership.updateMany({
        where: { userId: w.contractor.admin.userId, organizationId: w.contractor.id },
        data: { worksShifts: true },
      }),
    );
    await admin().get('/punch/card').expect(403);
    const me = await api.as(w.contractor.admin).get('/me').expect(200);
    expect(me.body.memberships[0].worksShifts).toBe(false);
  });
});

describe('isolation', () => {
  it('a manager reaches only their own store', async () => {
    await api.as(manager, w.a.id).get('/members').expect(404);
    await api.as(manager, w.pendingContractor.id).get('/orders').expect(404);
    await mgr()
      .get(`/finance/deliveries?provider_id=${w.b.id}&from=${day(-3)}&to=${day(0)}`)
      .expect(404);
  });
});

describe('notices', () => {
  it('order notices reach the manager; people and money notices do not', async () => {
    const mine = await api.as(manager).get('/notifications').expect(200);
    const types = mine.body.items.map((n: { type: string }) => n.type);
    expect(types.some((t: string) => t.startsWith('delivery.'))).toBe(true);
    expect(
      types.filter((t: string) => /^(payment|application\.(?!approved)|punch\.)/.test(t)),
    ).toEqual([]);
  });
});
