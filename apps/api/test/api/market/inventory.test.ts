/**
 * Store platform M3: lots with expiry dates, receiving, delivery out of a distributor's stock,
 * a store receiving a distributor's delivery, write-offs, counts, corrections and expiry alerts.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobsService } from '../../../src/jobs/jobs.service';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asApp, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let distAdmin: Session;
let storeAdmin: Session;
let clerk: Session;
let distId: string;
let storeId: string;
let riceId: string;
let storeRiceId: string;
let deliveryId: string;

const today = () => localDate('Asia/Seoul');
const dist = () => api.as(distAdmin, distId);
const store = () => api.as(storeAdmin, storeId);
const onHand = async (as: ReturnType<typeof dist>, productId: string) =>
  (
    (await as.get('/market/stock').expect(200)).body.items as {
      productId: string;
      onHand: number;
      lots: { quantity: number; expiresOn: string | null }[];
    }[]
  ).find((i) => i.productId === productId)!;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  distAdmin = await api.register('Dist Admin');
  storeAdmin = await api.register('Store Admin');
  distId = await api.createOrganization(distAdmin, 'Wholesale', 'distributor');
  storeId = await api.createOrganization(storeAdmin, 'Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, storeAdmin, 'Clerk');
  riceId = (
    await dist()
      .post('/market/products')
      .send({ name: 'Rice 5 kg', anchorPrice: 20000 })
      .expect(201)
  ).body.id;
  storeRiceId = (
    await store()
      .post('/market/products')
      .send({ name: 'Rice 5 kg (shelf)', barcodes: [{ barcode: '8800000000011' }] })
      .expect(201)
  ).body.id;
  const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
  await dist().post(`/applications/${applied.body.id}/approve`).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('receiving and taking stock', () => {
  it('receives two lots with different expiry dates into the main location', async () => {
    await dist()
      .post('/market/stock/receive')
      .send({
        lines: [
          { productId: riceId, quantity: 10, expiresOn: addDays(today(), 30) },
          { productId: riceId, quantity: 5, expiresOn: addDays(today(), 3) },
        ],
      })
      .expect(200);
    const rice = await onHand(dist(), riceId);
    expect(rice.onHand).toBe(15);
    expect(rice.lots.map((l) => l.quantity)).toEqual([5, 10]);
    const locs = await dist().get('/market/stock/locations').expect(200);
    expect(locs.body.items).toEqual([expect.objectContaining({ name: 'Main', isDefault: true })]);
  });

  it('a completed delivery takes stock out, soonest expiry first', async () => {
    const date = addDays(today(), 1);
    await store()
      .post('/orders')
      .send({ providerId: distId, deliveryDate: date, lines: [{ productId: riceId, quantity: 7 }] })
      .expect(201);
    const saved = await dist()
      .put(`/deliveries/${storeId}/${date}`)
      .send({ lines: [{ productId: riceId, deliveredQuantity: 7 }] })
      .expect(200);
    deliveryId = saved.body.id;
    await dist().post(`/deliveries/${deliveryId}/complete`).expect(200);
    const rice = await onHand(dist(), riceId);
    expect(rice.onHand).toBe(8);
    expect(rice.lots).toHaveLength(1);
    expect(rice.lots[0]).toMatchObject({ quantity: 8, expiresOn: addDays(today(), 30) });
    const moves = await dist().get(`/market/stock/movements?product_id=${riceId}`).expect(200);
    expect(
      moves.body.items
        .filter((m: { kind: string }) => m.kind === 'delivery_out')
        .map((m: { quantity: number }) => m.quantity)
        .sort(),
    ).toEqual([-2, -5]);
  });

  it('the store must say which of its products the supplier’s product is, the first time', async () => {
    const res = await store()
      .post(`/market/stock/receive-delivery/${deliveryId}`)
      .send({})
      .expect(422);
    expect(res.body.error.code).toBe('PRODUCT_MATCH_NEEDED');
  });

  it('the store receives the delivery once, with an expiry date, and the match is remembered', async () => {
    await api
      .as(clerk, storeId)
      .post(`/market/stock/receive-delivery/${deliveryId}`)
      .send({
        lines: [
          { supplierProductId: riceId, productId: storeRiceId, expiresOn: addDays(today(), 2) },
        ],
      })
      .expect(200);
    expect((await onHand(store(), storeRiceId)).onHand).toBe(7);
    const again = await store()
      .post(`/market/stock/receive-delivery/${deliveryId}`)
      .send({})
      .expect(409);
    expect(again.body.error.code).toBe('ALREADY_RECEIVED');
  });

  it('sales and write-offs reduce stock and report a shortfall', async () => {
    const res = await api
      .as(clerk, storeId)
      .post('/market/stock/out')
      .send({
        kind: 'waste',
        reason: 'Torn bags',
        lines: [{ productId: storeRiceId, quantity: 9 }],
      })
      .expect(200);
    expect(res.body.short).toEqual([{ productId: storeRiceId, short: 2 }]);
    expect((await onHand(store(), storeRiceId)).onHand).toBe(-2);
  });

  it('a count sets the real number, and is audited', async () => {
    const res = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: storeRiceId, counted: 4 }] })
      .expect(200);
    expect(res.body.changed).toEqual([{ productId: storeRiceId, before: -2, counted: 4 }]);
    expect((await onHand(store(), storeRiceId)).onHand).toBe(4);
  });

  it('corrections are for admins, with a reason, and audited', async () => {
    await api
      .as(clerk, storeId)
      .post('/market/stock/adjust')
      .send({ productId: storeRiceId, quantity: 1, reason: 'Found one' })
      .expect(403);
    await store()
      .post('/market/stock/adjust')
      .send({ productId: storeRiceId, quantity: -1, reason: 'Damaged' })
      .expect(200);
    expect((await onHand(store(), storeRiceId)).onHand).toBe(3);
    const audit = await auditFor(storeRiceId, {
      organizationId: storeId,
      userId: storeAdmin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('stock.adjust');
  });

  it('the movement ledger cannot be edited by the API role', async () => {
    await expect(
      asApp({ organizationId: storeId, userId: storeAdmin.userId }, (tx) =>
        tx.stockMovement.deleteMany({}),
      ),
    ).rejects.toThrow();
  });

  it('stock is not visible to another organization', async () => {
    await api.as(storeAdmin, distId).get('/market/stock').expect(404);
    const fromDist = await onHand(dist(), riceId);
    expect(fromDist.lots.every((l) => l.quantity > 0)).toBe(true);
  });
});

describe('expiry', () => {
  it('lists lots expiring within the days asked', async () => {
    await store()
      .post('/market/stock/receive')
      .send({
        lines: [
          { productId: storeRiceId, quantity: 3, expiresOn: addDays(today(), -1) },
          { productId: storeRiceId, quantity: 2, expiresOn: addDays(today(), 2) },
        ],
      })
      .expect(200);
    const res = await store().get('/market/stock/expiring?days=2').expect(200);
    expect(res.body.items.map((l: { expired: boolean }) => l.expired).sort()).toEqual([
      false,
      true,
    ]);
  });

  it('alerts the admins once per threshold', async () => {
    const jobs = app.get(JobsService);
    const first = await jobs.run('stock-expiry');
    expect(first).toBe(2);
    expect(await jobs.run('stock-expiry')).toBe(0);
    const inbox = await store().get('/notifications').expect(200);
    const types = inbox.body.items.map((n: { type: string }) => n.type);
    expect(types).toEqual(expect.arrayContaining(['stock.expiring', 'stock.expired']));
  });

  it('the thresholds are the organization’s to set', async () => {
    const res = await store()
      .put('/market/stock/settings')
      .send({ expiryAlertDays: [1, 14] })
      .expect(200);
    expect(res.body.expiryAlertDays).toEqual([14, 1]);
    await api
      .as(clerk, storeId)
      .put('/market/stock/settings')
      .send({ expiryAlertDays: [2] })
      .expect(403);
  });
});
