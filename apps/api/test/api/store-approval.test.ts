import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-07 (owner): the bakery or distributor chooses, per store, whether the store
 * approves each delivery (DEL-5). Off by default: a completed delivery is confirmed at once.
 */
let app: INestApplication;
let api: Api;
let w: World;
const ago = (n: number) => addDays(localDate('Asia/Seoul'), -n);
const admin = () => api.as(w.a.admin, w.a.id);
const store = () => api.as(w.contractor.admin, w.contractor.id);

/** Records and completes a delivery for a past day (the order is inserted, as in finance tests). */
async function deliver(date: string) {
  await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
    tx.order.create({
      data: {
        organizationId: w.a.id,
        contractorOrgId: w.contractor.id,
        deliveryDate: new Date(`${date}T00:00:00Z`),
        placedById: w.contractor.admin.userId,
        lines: { create: [{ productId: w.a.productId, productName: 'Alpha Bread', quantity: 5 }] },
      },
    }),
  );
  const saved = await admin()
    .put(`/deliveries/${w.contractor.id}/${date}`)
    .send({ lines: [{ productId: w.a.productId, deliveredQuantity: 5 }] })
    .expect(200);
  const done = await admin().post(`/deliveries/${saved.body.id}/complete`).expect(200);
  return done.body as { id: string; status: string; confirmedAt: string | null };
}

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

describe('store approval of deliveries (decided 2026-12-07)', () => {
  it('is off by default: a completed delivery is confirmed at once, audited as automatic', async () => {
    const list = await admin().get('/contractors').expect(200);
    expect(list.body.items[0]).toMatchObject({
      contractor: { id: w.contractor.id },
      storeApproval: false,
    });
    const d = await deliver(ago(5));
    expect(d.status).toBe('confirmed');
    expect(d.confirmedAt).not.toBeNull();
    // Nothing is left for the store to approve.
    await store().post(`/deliveries/${d.id}/confirm`).expect(409);
    const audit = await auditFor(d.id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['delivery.complete', 'delivery.auto_confirm']),
    );
    expect(audit.find((a) => a.action === 'delivery.auto_confirm')).toMatchObject({
      actorId: w.a.admin.userId,
      before: { status: 'completed' },
      after: { status: 'confirmed', reason: 'store_approval_off' },
    });
  });

  it('only the seller’s admins turn it on or off, audited', async () => {
    const url = `/contractors/${w.contractor.id}/store-approval`;
    await api.as(w.a.employee, w.a.id).put(url).send({ on: true }).expect(403);
    await store().put(url).send({ on: true }).expect(403);
    // Another bakery has no such store.
    await api.as(w.b.admin, w.b.id).put(url).send({ on: true }).expect(404);
    await admin().put(url).send({ on: 'yes' }).expect(400);
    const res = await admin().put(url).send({ on: true }).expect(200);
    expect(res.body).toEqual({ contractor: { id: w.contractor.id }, storeApproval: true });
    const audit = await auditFor(w.contractor.linkId, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.at(-1)).toMatchObject({
      action: 'contractor_link.store_approval_set',
      before: { storeApproval: false },
      after: { storeApproval: true },
    });
  });

  it('when on, the delivery waits for the store’s Approve (DEL-5)', async () => {
    const d = await deliver(ago(4));
    expect(d.status).toBe('completed');
    await admin().post(`/deliveries/${d.id}/confirm`).expect(403);
    const ok = await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    expect(ok.body.status).toBe('confirmed');
  });

  it('turning it off leaves a delivery already waiting for the store to approve', async () => {
    const waiting = await deliver(ago(3));
    expect(waiting.status).toBe('completed');
    await admin()
      .put(`/contractors/${w.contractor.id}/store-approval`)
      .send({ on: false })
      .expect(200);
    const still = await store().get(`/deliveries/${waiting.id}`).expect(200);
    expect(still.body.status).toBe('completed');
    await store().post(`/deliveries/${waiting.id}/confirm`).expect(200);
    // The next one is confirmed at once again.
    expect((await deliver(ago(2))).status).toBe('confirmed');
  });
});
