/**
 * Decided 2026-12-08 (owner): the truck. A store keeps orders it started, one per supplier, and
 * finishes them later. Saving replaces the lines; discarding or placing closes the draft and keeps
 * the row. Each person has their own truck; other organizations see nothing.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let dist: Session;
let dist2: Session;
let shop: Session;
let other: Session;
let distId: string;
let dist2Id: string;
let shopId: string;
let otherId: string;
let rice: string;
let oil: string;
const store = () => api.as(shop, shopId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  dist = await api.register('Dist One');
  dist2 = await api.register('Dist Two');
  shop = await api.register('Shop Owner');
  other = await api.register('Other Shop');
  distId = await api.createOrganization(dist, 'Rice House', 'distributor');
  dist2Id = await api.createOrganization(dist2, 'Oil House', 'distributor');
  shopId = await api.createOrganization(shop, 'Corner Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Far Mart', 'contractor');
  for (const [s, id] of [
    [dist, distId],
    [dist2, dist2Id],
  ] as const) {
    const applied = await store().post(`/organizations/${id}/applications`).expect(201);
    await api.as(s, id).post(`/applications/${applied.body.id}/approve`).expect(200);
  }
  rice = (
    await api
      .as(dist, distId)
      .post('/market/products')
      .send({ name: 'Rice', halalStatus: 'halal', anchorPrice: 20000 })
      .expect(201)
  ).body.id;
  oil = (
    await api
      .as(dist2, dist2Id)
      .post('/market/products')
      .send({ name: 'Oil', halalStatus: 'halal', anchorPrice: 9000 })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('the truck (saved orders)', () => {
  let riceDraft: string;

  it('keeps one saved order per supplier, separately', async () => {
    const a = await store()
      .put(`/market/order-drafts/${distId}`)
      .send({ lines: [{ productId: rice, quantity: 2, name: 'Rice', unitPrice: 20000 }] })
      .expect(200);
    expect(a.body.draft).toMatchObject({
      supplier: { id: distId, name: 'Rice House' },
      lineCount: 1,
      estimatedTotal: 40000,
    });
    riceDraft = a.body.draft.id;
    // Saving again for the same supplier replaces the lines of the same draft.
    const again = await store()
      .put(`/market/order-drafts/${distId}`)
      .send({
        lines: [{ productId: rice, quantity: 3, name: 'Rice', unitPrice: 20000 }],
        deliveryDate: '2030-01-02',
      })
      .expect(200);
    expect(again.body.draft).toMatchObject({
      id: riceDraft,
      estimatedTotal: 60000,
      deliveryDate: '2030-01-02',
    });
    await store()
      .put(`/market/order-drafts/${dist2Id}`)
      .send({ lines: [{ productId: oil, quantity: 1, name: 'Oil', unitPrice: 9000 }] })
      .expect(200);
    const truck = await store().get('/market/order-drafts').expect(200);
    expect(
      truck.body.items.map((d: { supplier: { name: string } }) => d.supplier.name).sort(),
    ).toEqual(['Oil House', 'Rice House']);
  });

  it('refuses a supplier the store does not buy from, and others see nothing', async () => {
    await store()
      .put(`/market/order-drafts/${otherId}`)
      .send({ lines: [{ productId: rice, quantity: 1, name: 'Rice', unitPrice: 1 }] })
      .expect(404);
    const theirs = await api.as(other, otherId).get('/market/order-drafts').expect(200);
    expect(theirs.body.items).toEqual([]);
    await api
      .as(other, otherId)
      .post(`/market/order-drafts/${riceDraft}/discard`)
      .send({})
      .expect(404);
    // A seller cannot keep a truck.
    const none = await api.as(dist, distId).get('/market/order-drafts').expect(200);
    expect(none.body.items).toEqual([]);
    await api
      .as(dist, distId)
      .put(`/market/order-drafts/${dist2Id}`)
      .send({ lines: [] })
      .expect(403);
  });

  it('discarding or placing closes it and keeps the row; both are audited', async () => {
    await store().post(`/market/order-drafts/${riceDraft}/discard`).send({}).expect(200);
    const truck = await store().get('/market/order-drafts').expect(200);
    expect(truck.body.items.map((d: { supplier: { name: string } }) => d.supplier.name)).toEqual([
      'Oil House',
    ]);
    const oilDraft = truck.body.items[0].id as string;
    await store()
      .post(`/market/order-drafts/${oilDraft}/discard`)
      .send({ reason: 'placed' })
      .expect(200);
    expect((await store().get('/market/order-drafts').expect(200)).body.items).toEqual([]);
    const rows = await asOwner({ organizationId: shopId, userId: shop.userId }, (tx) =>
      tx.orderDraft.findMany({ where: { organizationId: shopId }, orderBy: { createdAt: 'asc' } }),
    );
    expect(rows.map((r) => r.closedReason)).toEqual(['discarded', 'placed']);
    const audit = await auditFor(riceDraft, { organizationId: shopId, userId: shop.userId });
    expect(audit.map((a) => a.action)).toEqual([
      'order_draft.save',
      'order_draft.save',
      'order_draft.discard',
    ]);
    // A new save for the same supplier starts a new draft.
    const fresh = await store()
      .put(`/market/order-drafts/${distId}`)
      .send({ lines: [{ productId: rice, quantity: 1, name: 'Rice', unitPrice: 20000 }] })
      .expect(200);
    expect(fresh.body.draft.id).not.toBe(riceDraft);
    // Saving no lines closes it.
    const none = await store()
      .put(`/market/order-drafts/${distId}`)
      .send({ lines: [] })
      .expect(200);
    expect(none.body).toEqual({ draft: null });
  });
});
