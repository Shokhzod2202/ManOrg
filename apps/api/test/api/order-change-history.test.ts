import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-29: order changes keep a history with who decided; a rejected change can be
 * accepted later by an admin; and the provider can accept every change automatically.
 */
let app: INestApplication;
let api: Api;
let w: World;
let orderId: string;
const cafe = () => api.as(w.contractor.admin, w.contractor.id);
const admin = () => api.as(w.a.admin, w.a.id);
const quantity = async () =>
  (await admin().get(`/orders/${orderId}`).expect(200)).body.lines.find(
    (l: { productId: string }) => l.productId === w.a.productId,
  ).quantity;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  orderId = (
    await cafe()
      .post('/orders')
      .send({
        providerId: w.a.id,
        deliveryDate: addDays(localDate('Asia/Seoul'), 2),
        lines: [{ productId: w.a.productId, quantity: 10 }],
      })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('order change history', () => {
  let itemId: string;

  it('keeps a rejected change with who rejected it', async () => {
    const asked = await cafe()
      .post(`/orders/${orderId}/change-requests`)
      .send({ lines: [{ productId: w.a.productId, quantity: 15 }], note: 'Party' })
      .expect(201);
    itemId = asked.body.items[0].id;
    expect(asked.body.items[0]).toMatchObject({ status: 'pending', autoAccepted: false });
    await api.as(w.a.employee, w.a.id).post(`/order-change-items/${itemId}/reject`).expect(200);
    const history = await admin().get('/order-change-requests?status=closed').expect(200);
    expect(history.body.items[0]).toMatchObject({
      requestedBy: { id: w.contractor.admin.userId },
      items: [
        expect.objectContaining({
          status: 'rejected',
          decidedBy: { id: w.a.employee.userId, name: expect.any(String) },
        }),
      ],
    });
    // The contractor sees it too.
    const theirs = await cafe().get('/order-change-requests?status=closed').expect(200);
    expect(theirs.body.items[0].items[0].status).toBe('rejected');
    expect(await quantity()).toBe(10);
  });

  it('shows only the chosen delivery days when asked (decided 2026-12-04)', async () => {
    const day = addDays(localDate('Asia/Seoul'), 2);
    const that = await admin().get(`/order-change-requests?status=closed&dates=${day}`).expect(200);
    expect(that.body.items.length).toBeGreaterThan(0);
    expect(that.body.items.every((c: { deliveryDate: string }) => c.deliveryDate === day)).toBe(
      true,
    );
    const other = await admin()
      .get(`/order-change-requests?status=closed&dates=${addDays(day, 1)},${addDays(day, 2)}`)
      .expect(200);
    expect(other.body.items).toEqual([]);
    await admin().get('/order-change-requests?status=closed&dates=tomorrow').expect(400);
  });

  it('lets an admin accept a rejected change later, audited', async () => {
    await api
      .as(w.a.employee, w.a.id)
      .post(`/order-change-items/${itemId}/accept-rejected`)
      .expect(403);
    await cafe().post(`/order-change-items/${itemId}/accept-rejected`).expect(403);
    const res = await admin().post(`/order-change-items/${itemId}/accept-rejected`).expect(200);
    expect(res.body.items[0]).toMatchObject({
      status: 'accepted',
      decidedBy: { id: w.a.admin.userId, name: expect.any(String) },
    });
    expect(await quantity()).toBe(15);
    await admin().post(`/order-change-items/${itemId}/accept-rejected`).expect(409);
    const audit = await auditFor(orderId, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toContain('order.change_reject_undone');
  });

  it('applies changes at once with "accept automatically" on', async () => {
    const setting = await admin().get('/organization/order-changes').expect(200);
    expect(setting.body.autoAccept).toBe(false);
    await api
      .as(w.a.employee, w.a.id)
      .put('/organization/order-changes')
      .set('If-Match', String(setting.body.version))
      .send({ autoAccept: true })
      .expect(403);
    await admin()
      .put('/organization/order-changes')
      .set('If-Match', String(setting.body.version))
      .send({ autoAccept: true })
      .expect(200);
    const asked = await cafe()
      .post(`/orders/${orderId}/change-requests`)
      .send({ lines: [{ productId: w.a.productId, quantity: 7 }] })
      .expect(201);
    expect(asked.body).toMatchObject({
      status: 'closed',
      items: [expect.objectContaining({ status: 'accepted', autoAccepted: true, decidedBy: null })],
    });
    expect(await quantity()).toBe(7);
    const open = await admin().get('/order-change-requests?status=open').expect(200);
    expect(open.body.items).toEqual([]);
    const audit = await auditFor(orderId, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toContain('order.change_auto_accept');
  });
});
