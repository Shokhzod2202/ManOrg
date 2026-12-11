import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate, weekdayIn } from '../../src/common/time';
import { PaymentRequestsService } from '../../src/finance/payment-requests.service';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-10 (owner): a distributor asks its stores for payment after a confirmed
 * delivery and reminds them on a schedule (weekly, or N days after an unpaid delivery), with a
 * default and per-store overrides. Once a day at most; nothing is asked of a store that owes
 * nothing; bakeries are unchanged.
 */
let app: INestApplication;
let api: Api;
let requests: PaymentRequestsService;
let dist: { id: string; admin: Session };
let other: { id: string; admin: Session };
let store: { id: string; admin: Session };
let quiet: { id: string; admin: Session };
let clerk: Session;
let productId = '';
const today = () => localDate('Asia/Seoul');
const d = () => api.as(dist.admin, dist.id);

async function link(storeId: string, by: Session) {
  await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
    tx.contractorLink.create({
      data: {
        organizationId: dist.id,
        contractorOrgId: storeId,
        status: 'approved',
        requestedById: by.userId,
      },
    }),
  );
}

/** A completed (and, with store approval off, confirmed) delivery of 5 × 1,000 won. */
async function deliver(storeId: string, by: Session, date: string) {
  await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
    tx.order.create({
      data: {
        organizationId: dist.id,
        contractorOrgId: storeId,
        deliveryDate: new Date(`${date}T00:00:00Z`),
        placedById: by.userId,
        lines: { create: [{ productId, productName: 'Rice', quantity: 5 }] },
      },
    }),
  );
  const saved = await d()
    .put(`/deliveries/${storeId}/${date}`)
    .send({ lines: [{ productId, deliveredQuantity: 5 }] })
    .expect(200);
  const done = await d().post(`/deliveries/${saved.body.id}/complete`).expect(200);
  return done.body as { id: string; status: string };
}

const noticesOf = (user: Session, type: string) =>
  asOwner({ organizationId: dist.id, userId: user.userId }, (tx) =>
    tx.notification.findMany({
      where: { userId: user.userId, type },
      orderBy: { createdAt: 'asc' },
    }),
  );

const rule = {
  afterDelivery: true,
  reminder: 'off',
  weekday: 1,
  time: '10:00',
  days: 7,
};

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  requests = app.get(PaymentRequestsService);
  const org = async (name: string, type: 'distributor' | 'contractor') => {
    const admin = await api.register(`${name} Admin`);
    return { id: await api.createOrganization(admin, name, type), admin };
  };
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  store = await org('Mezana Market', 'contractor');
  quiet = await org('Quiet Mart', 'contractor');
  clerk = await api.hireEmployee(dist.id, dist.admin, 'Warehouse Clerk');
  productId = (
    await d().post('/market/products').send({ name: 'Rice', anchorPrice: 1000 }).expect(201)
  ).body.id;
  await link(store.id, store.admin);
  await link(quiet.id, quiet.admin);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('payment requests (decided 2026-12-10)', () => {
  it('asks nothing until the distributor turns it on', async () => {
    const res = await d().get('/payment-requests/settings').expect(200);
    expect(res.body.default).toEqual({
      version: 0,
      rule: { afterDelivery: false, reminder: 'off', weekday: 1, time: '10:00', days: 7 },
    });
    expect(res.body.stores.map((s: { contractor: { name: string } }) => s.contractor.name)).toEqual(
      ['Mezana Market', 'Quiet Mart'],
    );
    const del = await deliver(store.id, store.admin, addDays(today(), -10));
    expect(del.status).toBe('confirmed');
    expect(await noticesOf(store.admin, 'payment.requested')).toHaveLength(0);
  });

  it('only the distributor’s admins change it; checked and versioned', async () => {
    const body = { contractorId: null, version: 0, custom: true, ...rule };
    await api.as(clerk, dist.id).put('/payment-requests/settings').send(body).expect(403);
    await api.as(store.admin, store.id).get('/payment-requests/settings').expect(403);
    await d()
      .put('/payment-requests/settings')
      .send({ ...body, time: '25:00' })
      .expect(400);
    await d()
      .put('/payment-requests/settings')
      .send({ ...body, days: 0 })
      .expect(400);
    // Another distributor cannot name this store.
    await api
      .as(other.admin, other.id)
      .put('/payment-requests/settings')
      .send({ ...body, contractorId: store.id })
      .expect(404);
    const res = await d().put('/payment-requests/settings').send(body).expect(200);
    expect(res.body.default).toMatchObject({ version: 1, rule: { afterDelivery: true } });
    await d().put('/payment-requests/settings').send(body).expect(409);
    const audit = await auditFor(dist.id, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.at(-1)).toMatchObject({
      action: 'payment_requests.settings',
      before: null,
      after: { afterDelivery: true, reminder: 'off' },
    });
  });

  it('asks the store’s admins to pay once a delivery is confirmed, with what is due', async () => {
    const del = await deliver(store.id, store.admin, addDays(today(), -9));
    const asked = await noticesOf(store.admin, 'payment.requested');
    expect(asked).toHaveLength(1);
    expect(asked[0]!.payload).toMatchObject({
      deliveryId: del.id,
      amount: 5000,
      due: 10000,
      sellerName: 'Halal Wholesale',
    });
    // Kept with the distributor; its own people are not told.
    expect(asked[0]!.organizationId).toBe(dist.id);
    expect(await noticesOf(dist.admin, 'payment.requested')).toHaveLength(0);
  });

  it('a store with its own rule follows it', async () => {
    const res = await d()
      .put('/payment-requests/settings')
      .send({ contractorId: quiet.id, version: 0, custom: true, ...rule, afterDelivery: false })
      .expect(200);
    expect(
      res.body.stores.find((s: { contractor: { id: string } }) => s.contractor.id === quiet.id),
    ).toMatchObject({ custom: true, version: 1, rule: { afterDelivery: false }, due: 0 });
    await deliver(quiet.id, quiet.admin, addDays(today(), -9));
    expect(await noticesOf(quiet.admin, 'payment.requested')).toHaveLength(0);
  });

  it('a reminder by hand goes once a day, and never when nothing is due', async () => {
    const remind = (contractorId: string) =>
      d().post('/payment-requests/remind').send({ contractorId });
    await api
      .as(clerk, dist.id)
      .post('/payment-requests/remind')
      .send({ contractorId: store.id })
      .expect(403);
    await remind('not-a-uuid').expect(400);
    await api
      .as(other.admin, other.id)
      .post('/payment-requests/remind')
      .send({ contractorId: store.id })
      .expect(404);
    expect((await remind(store.id).expect(200)).body).toEqual({
      sent: true,
      reason: null,
      due: 10000,
    });
    expect((await remind(store.id).expect(200)).body).toMatchObject({
      sent: false,
      reason: 'already_today',
    });
    const got = await noticesOf(store.admin, 'payment.reminder');
    expect(got).toHaveLength(1);
    expect(got[0]!.payload).toMatchObject({ due: 10000, by: 'hand' });
    // A store that paid in full is not reminded.
    const fresh = await (async () => {
      const admin = await api.register('Paid Admin');
      return { id: await api.createOrganization(admin, 'Paid Mart', 'contractor'), admin };
    })();
    await link(fresh.id, fresh.admin);
    expect((await remind(fresh.id).expect(200)).body).toEqual({
      sent: false,
      reason: 'nothing_due',
      due: 0,
    });
  });

  it('reminds weekly on the chosen day after the chosen time, once', async () => {
    const now = new Date();
    const cur = (await d().get('/payment-requests/settings').expect(200)).body;
    await d()
      .put('/payment-requests/settings')
      .send({
        contractorId: null,
        version: cur.default.version,
        custom: true,
        ...rule,
        reminder: 'weekly',
        weekday: weekdayIn('Asia/Seoul', now),
        time: '00:00',
      })
      .expect(200);
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.contractorLink.updateMany({
        where: { organizationId: dist.id },
        data: { paymentRemindedOn: null },
      }),
    );
    // The store with its own rule (no reminder) and the one owing nothing are skipped.
    expect(await requests.runDue(now)).toBe(1);
    expect(await requests.runDue(now)).toBe(0);
    expect(await noticesOf(store.admin, 'payment.reminder')).toHaveLength(2);
    expect(await noticesOf(quiet.admin, 'payment.reminder')).toHaveLength(0);
  });

  it('reminds N days after a delivery that is still unpaid', async () => {
    const cur = (await d().get('/payment-requests/settings').expect(200)).body;
    await d()
      .put('/payment-requests/settings')
      .send({
        contractorId: null,
        version: cur.default.version,
        custom: true,
        ...rule,
        reminder: 'days_after',
        time: '00:00',
        days: 9,
      })
      .expect(200);
    const reset = () =>
      asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
        tx.contractorLink.updateMany({
          where: { organizationId: dist.id },
          data: { paymentRemindedOn: null },
        }),
      );
    await reset();
    // The store has an unpaid delivery dated 9 days ago.
    expect(await requests.runDue()).toBe(1);
    const last = (await noticesOf(store.admin, 'payment.reminder')).at(-1);
    expect(last!.payload).toMatchObject({ by: 'days_after', deliveryDate: addDays(today(), -9) });
    // 8 days: no delivery on that day, no reminder.
    const again = (await d().get('/payment-requests/settings').expect(200)).body;
    await d()
      .put('/payment-requests/settings')
      .send({
        contractorId: null,
        version: again.default.version,
        custom: true,
        ...rule,
        reminder: 'days_after',
        time: '00:00',
        days: 8,
      })
      .expect(200);
    await reset();
    expect(await requests.runDue()).toBe(0);
  });

  it('bakeries are unchanged', async () => {
    const admin = await api.register('Bakery Admin');
    const bakery = await api.createOrganization(admin, 'Corner Bakery', 'provider');
    await api.as(admin, bakery).get('/payment-requests/settings').expect(403);
  });
});
