import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-11 (owner): a bakery sets barcodes on its products; a store that turned on
 * "put accepted deliveries into stock" gets a confirmed delivery into its stock by itself, at its
 * items with the same barcodes. A line without a match stops it, and the store is asked.
 */
let app: INestApplication;
let api: Api;
let w: World;
let shelfId: string;
let plainId: string;
const CODE = '8801234500017';
const ago = (n: number) => addDays(localDate('Asia/Seoul'), -n);
const bakery = () => api.as(w.a.admin, w.a.id);
const store = () => api.as(w.contractor.admin, w.contractor.id);
const onHand = async (productId: string) =>
  (
    (await store().get('/market/stock').expect(200)).body.items as {
      productId: string;
      onHand: number;
    }[]
  ).find((i) => i.productId === productId)?.onHand ?? 0;

/** Records and completes a delivery for a past day (the order is inserted, as in finance tests). */
async function deliver(date: string, lines: { productId: string; name: string; n: number }[]) {
  await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
    tx.order.create({
      data: {
        organizationId: w.a.id,
        contractorOrgId: w.contractor.id,
        deliveryDate: new Date(`${date}T00:00:00Z`),
        placedById: w.contractor.admin.userId,
        lines: {
          create: lines.map((l) => ({
            productId: l.productId,
            productName: l.name,
            quantity: l.n,
          })),
        },
      },
    }),
  );
  const saved = await bakery()
    .put(`/deliveries/${w.contractor.id}/${date}`)
    .send({ lines: lines.map((l) => ({ productId: l.productId, deliveredQuantity: l.n })) })
    .expect(200);
  const done = await bakery().post(`/deliveries/${saved.body.id}/complete`).expect(200);
  return done.body as { id: string; status: string };
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  shelfId = (
    await store()
      .post('/market/products')
      .send({ name: 'Somsa (shelf)', barcodes: [{ barcode: CODE }] })
      .expect(201)
  ).body.id;
  plainId = (
    await bakery()
      .post('/products')
      .send({ name: 'Plain bun', minutesPer10: 10, unitPrice: 1000 })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('bakery product barcodes (decided 2026-12-11)', () => {
  it('an admin adds one; the bakery product shows it; audited', async () => {
    const url = `/market/products/${w.a.productId}/barcodes`;
    await api.as(w.a.employee, w.a.id).post(url).send({ barcode: CODE }).expect(403);
    // Another bakery does not see this product.
    await api.as(w.b.admin, w.b.id).post(url).send({ barcode: CODE }).expect(404);
    await bakery().post(url).send({ barcode: '12' }).expect(400);
    await bakery().post(url).send({ barcode: CODE }).expect(201);
    await bakery().post(url).send({ barcode: CODE }).expect(409);
    const p = await bakery().get(`/products/${w.a.productId}`).expect(200);
    expect(p.body.barcodes).toEqual([{ id: expect.any(String), barcode: CODE, unitsPerScan: 1 }]);
    const audit = await auditFor(w.a.productId, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('product.barcode.add');
  });
});

describe('automatic stock-in of accepted deliveries (decided 2026-12-11)', () => {
  it('is off by default: a confirmed delivery does not change the store’s stock', async () => {
    const s = await store().get('/market/stock/settings').expect(200);
    expect(s.body.autoReceiveDeliveries).toBe(false);
    const d = await deliver(ago(10), [{ productId: w.a.productId, name: 'Alpha Bread', n: 4 }]);
    expect(d.status).toBe('confirmed');
    expect(await onHand(shelfId)).toBe(0);
  });

  it('only the store’s admins turn it on, audited; a body must say something', async () => {
    const url = '/market/stock/settings';
    const clerk = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Clerk');
    await api.as(clerk, w.contractor.id).put(url).send({ autoReceiveDeliveries: true }).expect(403);
    await store().put(url).send({}).expect(400);
    await store().put(url).send({ autoReceiveDeliveries: 'yes' }).expect(400);
    const r = await store().put(url).send({ autoReceiveDeliveries: true }).expect(200);
    // Expiry days are kept when only the switch is sent.
    expect(r.body).toEqual({ expiryAlertDays: [7, 3, 1], autoReceiveDeliveries: true });
    const audit = await auditFor(w.contractor.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.find((a) => a.action === 'stock.settings')).toMatchObject({
      before: { autoReceiveDeliveries: false },
      after: { autoReceiveDeliveries: true },
    });
  });

  it('on: a delivery confirmed at once goes into stock at the item with the same barcode', async () => {
    const d = await deliver(ago(9), [{ productId: w.a.productId, name: 'Alpha Bread', n: 5 }]);
    expect(d.status).toBe('confirmed');
    expect(await onHand(shelfId)).toBe(5);
    // Once: taking it in by hand is refused.
    const again = await store()
      .post(`/market/stock/receive-delivery/${d.id}`)
      .send({ lines: [] })
      .expect(409);
    expect(again.body.error.code).toBe('ALREADY_RECEIVED');
    const audit = await auditFor(d.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.find((a) => a.action === 'stock.auto_receive')).toMatchObject({
      actorId: w.a.admin.userId,
      after: { lines: [{ productId: shelfId, quantity: 5 }], reason: 'auto_receive_on' },
    });
  });

  it('when the store approves deliveries, it goes in when the store accepts it', async () => {
    await bakery()
      .put(`/contractors/${w.contractor.id}/store-approval`)
      .send({ on: true })
      .expect(200);
    const d = await deliver(ago(8), [{ productId: w.a.productId, name: 'Alpha Bread', n: 3 }]);
    expect(d.status).toBe('completed');
    expect(await onHand(shelfId)).toBe(5);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(8);
  });

  it('a line without a match takes nothing in and asks the store’s admins', async () => {
    const d = await deliver(ago(7), [
      { productId: w.a.productId, name: 'Alpha Bread', n: 2 },
      { productId: plainId, name: 'Plain bun', n: 6 },
    ]);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(8);
    const inbox = await api.as(w.contractor.admin).get('/notifications').expect(200);
    expect(
      inbox.body.items.find((n: { type: string }) => n.type === 'stock.receive_needed'),
    ).toMatchObject({ payload: { deliveryId: d.id, items: ['Plain bun'] } });
    // Chosen by hand once, it can be taken in as usual.
    const plainShelf = (
      await store().post('/market/products').send({ name: 'Bun (shelf)' }).expect(201)
    ).body.id;
    await store()
      .post(`/market/stock/receive-delivery/${d.id}`)
      .send({ lines: [{ supplierProductId: plainId, productId: plainShelf }] })
      .expect(200);
    expect(await onHand(shelfId)).toBe(10);
    expect(await onHand(plainShelf)).toBe(6);
  });

  it('another organization cannot read or change this store’s setting', async () => {
    await api.as(w.a.admin, w.contractor.id).get('/market/stock/settings').expect(404);
    const b = await api.as(w.b.admin, w.b.id).get('/market/stock/settings').expect(200);
    expect(b.body.autoReceiveDeliveries).toBe(false);
  });
});
