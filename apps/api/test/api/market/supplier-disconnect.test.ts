/**
 * Decided 2026-12-22 (owner): a store disconnects a supplier. It leaves the store's suppliers,
 * nothing new can be ordered, old invoices and money stay readable for both sides, and the store
 * can ask to connect again.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let distAdmin: Session;
let storeAdmin: Session;
let otherAdmin: Session;
let clerk: Session;
let distId: string;
let storeId: string;
let otherId: string;
let riceId: string;

const today = () => localDate('Asia/Seoul');
const dist = () => api.as(distAdmin, distId);
const store = () => api.as(storeAdmin, storeId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  distAdmin = await api.register('Dist Admin');
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  distId = await api.createOrganization(distAdmin, 'Wholesale', 'distributor');
  storeId = await api.createOrganization(storeAdmin, 'Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, storeAdmin, 'Clerk');
  riceId = (
    await dist().post('/market/products').send({ name: 'Rice', anchorPrice: 20000 }).expect(201)
  ).body.id;
  const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
  await dist().post(`/applications/${applied.body.id}/approve`).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('disconnect a supplier', () => {
  const date = () => addDays(today(), 2);

  it('is refused while an order is still open', async () => {
    await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: date(),
        lines: [{ productId: riceId, quantity: 3 }],
      })
      .expect(201);
    const r = await store().post(`/market/suppliers/${distId}/disconnect`).send({}).expect(409);
    expect(r.body.code ?? r.body.error?.code).toBe('OPEN_ORDERS');
  });

  it('needs a store admin, a known supplier and a valid body', async () => {
    await api
      .as(clerk, storeId)
      .post(`/market/suppliers/${distId}/disconnect`)
      .send({})
      .expect(403);
    // Another store has no link with this supplier.
    await api
      .as(otherAdmin, otherId)
      .post(`/market/suppliers/${distId}/disconnect`)
      .send({})
      .expect(404);
    await store()
      .post(`/market/suppliers/${distId}/disconnect`)
      .send({ reason: 'x'.repeat(301) })
      .expect(400);
    await store().post(`/market/suppliers/${distId}/disconnect`).send({ extra: 1 }).expect(400);
  });

  it('after delivery it disconnects; the supplier leaves the list, old money stays', async () => {
    const saved = await dist()
      .put(`/deliveries/${storeId}/${date()}`)
      .send({ lines: [{ productId: riceId, deliveredQuantity: 3 }] })
      .expect(200);
    await dist().post(`/deliveries/${saved.body.id}/complete`).expect(200);

    const r = await store()
      .post(`/market/suppliers/${distId}/disconnect`)
      .send({ reason: 'They stopped using the app' })
      .expect(200);
    expect(r.body.status).toBe('disconnected');

    const list = await store().get('/market/suppliers').expect(200);
    expect(
      list.body.items.some((s: { organization: { id: string } }) => s.organization.id === distId),
    ).toBe(false);
    const gone = await store().get('/market/suppliers/disconnected').expect(200);
    expect(gone.body.items).toEqual([
      expect.objectContaining({
        organization: expect.objectContaining({ id: distId, name: 'Wholesale' }),
      }),
    ]);

    // Nothing new: no catalog, no order.
    await store().get(`/market/suppliers/${distId}/catalog`).expect(404);
    await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: addDays(today(), 3),
        lines: [{ productId: riceId, quantity: 1 }],
      })
      .expect(404);

    // Old money is still there for both sides.
    const mine = await store().get(`/finance/summary?provider_id=${distId}`).expect(200);
    expect(mine.body.totals.deliveredValue).toBe(60000);
    const theirs = await dist().get(`/finance/summary?contractor_id=${storeId}`).expect(200);
    expect(theirs.body.totals.deliveredValue).toBe(60000);

    const audit = await auditFor(r.body.linkId, {
      organizationId: storeId,
      userId: storeAdmin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('contractor_link.disconnect');
    const inbox = await api.as(distAdmin, distId).get('/notifications').expect(200);
    expect(inbox.body.items.some((n: { type: string }) => n.type === 'supplier.disconnected')).toBe(
      true,
    );
  });

  it('another store sees none of it', async () => {
    const r = await api.as(otherAdmin, otherId).get('/market/suppliers/disconnected').expect(200);
    expect(r.body.items).toEqual([]);
    await api.as(otherAdmin, otherId).get(`/finance/summary?provider_id=${distId}`).expect(404);
  });

  it('a second disconnect is a 404, and connecting again works', async () => {
    await store().post(`/market/suppliers/${distId}/disconnect`).send({}).expect(404);
    const again = await store().post(`/organizations/${distId}/applications`).expect(201);
    expect(again.body.status).toBe('pending');
    const gone = await store().get('/market/suppliers/disconnected').expect(200);
    expect(gone.body.items).toEqual([]);
    await dist().post(`/applications/${again.body.id}/approve`).expect(200);
    await store().get(`/market/suppliers/${distId}/catalog`).expect(200);
  });
});
