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
let plainShelf: string;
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
async function deliver(
  date: string,
  lines: { productId: string; name: string; n: number }[],
  from: World['a'] = w.a,
) {
  await asOwner({ organizationId: from.id, userId: from.admin.userId }, (tx) =>
    tx.order.create({
      data: {
        organizationId: from.id,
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
  const seller = api.as(from.admin, from.id);
  const saved = await seller
    .put(`/deliveries/${w.contractor.id}/${date}`)
    .send({ lines: lines.map((l) => ({ productId: l.productId, deliveredQuantity: l.n })) })
    .expect(200);
  const done = await seller.post(`/deliveries/${saved.body.id}/complete`).expect(200);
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
    expect(r.body).toEqual({
      expiryAlertDays: [7, 3, 1],
      autoReceiveDeliveries: true,
      nearExpiryDays: null,
      posName: null,
    });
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
    // Decided 2026-12-29 (owner): bought again, so it is sold again.
    await store().put(`/market/products/${shelfId}/selling`).send({ selling: false }).expect(200);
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
    const stock = await store().get('/market/stock').expect(200);
    expect(
      stock.body.items.find((i: { productId: string }) => i.productId === shelfId),
    ).toMatchObject({ onHand: 5, sellingStopped: false });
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
    plainShelf = (await store().post('/market/products').send({ name: 'Bun (shelf)' }).expect(201))
      .body.id;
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

describe('taking a delivery out of stock after asking to correct it (decided 2026-12-10)', () => {
  it('needs a correction request; suggests the difference once approved; audited; can go in again', async () => {
    // By hand: with Auto Stock In off, an approved correction leaves stock to the store.
    await store().put('/market/stock/settings').send({ autoReceiveDeliveries: false }).expect(200);
    const start = await onHand(shelfId);
    const d = await deliver(ago(6), [{ productId: w.a.productId, name: 'Alpha Bread', n: 10 }]);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(start);
    await store().post(`/market/stock/receive-delivery/${d.id}`).send({ lines: [] }).expect(200);
    expect(await onHand(shelfId)).toBe(start + 10);
    const url = `/market/stock/receive-delivery/${d.id}/take-out`;
    const takeOut = (quantity: number) =>
      store()
        .post(url)
        .send({ lines: [{ productId: shelfId, quantity }] });

    // Not before the store has asked for a correction.
    expect((await takeOut(3).expect(422)).body.error.code).toBe('CORRECTION_NEEDED');
    let preview = await store().get(`/market/stock/receive-delivery/${d.id}`).expect(200);
    expect(preview.body).toMatchObject({ received: true, takeOut: null });

    const asked = await store()
      .post(`/deliveries/${d.id}/change-requests`)
      .send({
        lines: [{ productId: w.a.productId, deliveredQuantity: 7 }],
        reason: 'Only 7 came',
      })
      .expect(201);
    // Asked but not answered yet: everything this delivery put in is suggested.
    preview = await store().get(`/market/stock/receive-delivery/${d.id}`).expect(200);
    expect(preview.body.takeOut).toEqual({
      correction: 'pending',
      lines: [{ productId: shelfId, productName: 'Somsa (shelf)', inStock: 10, suggested: 10 }],
    });
    // Approved: only what came in beyond the corrected quantity.
    await bakery()
      .post(`/deliveries/${d.id}/change-requests/${asked.body.pendingChange.id}/decision`)
      .send({ decision: 'approve' })
      .expect(200);
    preview = await store().get(`/market/stock/receive-delivery/${d.id}`).expect(200);
    expect(preview.body.takeOut).toMatchObject({
      correction: 'approved',
      lines: [{ productId: shelfId, inStock: 10, suggested: 3 }],
    });

    // Validation, permissions and isolation.
    await takeOut(11).expect(400);
    await store()
      .post(url)
      .send({ lines: [{ productId: plainId, quantity: 1 }] })
      .expect(400);
    await store().post(url).send({ lines: [] }).expect(400);
    await api
      .as(w.b.admin, w.b.id)
      .post(url)
      .send({ lines: [{ productId: shelfId, quantity: 1 }] })
      .expect(404);
    await api.http.post(`/api/v1${url}`).send({}).expect(401);

    const res = await takeOut(3).expect(200);
    expect(res.body).toEqual({ takenOut: 1, stillInStock: true });
    expect(await onHand(shelfId)).toBe(start + 7);
    const audit = await auditFor(d.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.find((a) => a.action === 'stock.delivery_take_out')).toMatchObject({
      before: { [shelfId]: 10 },
      after: { takenOut: { [shelfId]: 3 }, reason: 'Delivery correction' },
    });
    // Still in stock, so it is not taken in twice.
    await store().post(`/market/stock/receive-delivery/${d.id}`).send({ lines: [] }).expect(409);

    // All of it out, then in again at the corrected quantity.
    await takeOut(7).expect(200);
    expect(await onHand(shelfId)).toBe(start);
    preview = await store().get(`/market/stock/receive-delivery/${d.id}`).expect(200);
    expect(preview.body).toMatchObject({ received: false, takeOut: null });
    await store().post(`/market/stock/receive-delivery/${d.id}`).send({ lines: [] }).expect(200);
    expect(await onHand(shelfId)).toBe(start + 7);
  });
});

describe('Auto Stock In follows an approved correction (decided 2026-12-12)', () => {
  const settings = (on: boolean) =>
    store().put('/market/stock/settings').send({ autoReceiveDeliveries: on }).expect(200);
  const ask = (
    who: () => ReturnType<typeof store>,
    id: string,
    lines: { productId: string; deliveredQuantity: number }[],
  ) =>
    who()
      .post(`/deliveries/${id}/change-requests`)
      .send({ lines, reason: 'Counted again' })
      .expect(201)
      .then((r) => r.body.pendingChange.id as string);
  const decide = (who: () => ReturnType<typeof store>, id: string, requestId: string) =>
    who()
      .post(`/deliveries/${id}/change-requests/${requestId}/decision`)
      .send({ decision: 'approve' });
  const preview = async (id: string) =>
    (await store().get(`/market/stock/receive-delivery/${id}`).expect(200)).body;

  it('20 taken in by itself, corrected to 15: stock goes down 5, linked and audited, once', async () => {
    await settings(true);
    const start = await onHand(shelfId);
    const d = await deliver(ago(5), [{ productId: w.a.productId, name: 'Alpha Bread', n: 20 }]);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(start + 20);

    const requestId = await ask(store, d.id, [{ productId: w.a.productId, deliveredQuantity: 15 }]);
    // Not before the other side agrees.
    expect(await onHand(shelfId)).toBe(start + 20);
    await decide(bakery, d.id, requestId).expect(200);
    expect(await onHand(shelfId)).toBe(start + 15);

    const moves = await store().get(`/market/stock/movements?product_id=${shelfId}`).expect(200);
    expect(
      moves.body.items.filter((m: { refId: string | null }) => m.refId === d.id),
    ).toContainEqual(
      expect.objectContaining({
        kind: 'adjust',
        quantity: -5,
        reason: 'Delivery correction (Auto Stock In)',
      }),
    );
    const audit = await auditFor(d.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.find((a) => a.action === 'stock.auto_correct')).toMatchObject({
      actorId: w.a.admin.userId,
      before: { [shelfId]: 20 },
      after: { lines: [{ productId: shelfId, quantity: 15 }], requestId },
    });
    expect((await preview(d.id)).autoStockIn).toEqual({
      on: true,
      received: true,
      corrected: true,
    });
    // Deciding again changes nothing.
    await decide(bakery, d.id, requestId).expect(409);
    expect(await onHand(shelfId)).toBe(start + 15);
    // Taking it in by hand is still refused.
    await store().post(`/market/stock/receive-delivery/${d.id}`).send({ lines: [] }).expect(409);
  });

  it('corrected up, with a product added: the rest comes in at the matched items', async () => {
    const shelf = await onHand(shelfId);
    const bun = await onHand(plainShelf);
    const d = await deliver(ago(4), [{ productId: w.a.productId, name: 'Alpha Bread', n: 3 }]);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(shelf + 3);
    // The bakery asks this time; the store agrees.
    const requestId = await ask(bakery, d.id, [
      { productId: w.a.productId, deliveredQuantity: 5 },
      { productId: plainId, deliveredQuantity: 4 },
    ]);
    await decide(store, d.id, requestId).expect(200);
    expect(await onHand(shelfId)).toBe(shelf + 5);
    // Plain bun was matched by hand earlier, so it is remembered.
    expect(await onHand(plainShelf)).toBe(bun + 4);
  });

  it('already sold: the correction stops at 0 and records the shortfall', async () => {
    const d = await deliver(ago(3), [{ productId: plainId, name: 'Plain bun', n: 4 }]);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    const have = await onHand(plainShelf);
    await store()
      .post('/market/stock/adjust')
      .send({ productId: plainShelf, quantity: -have, reason: 'Sold at the counter' })
      .expect(200);
    expect(await onHand(plainShelf)).toBe(0);
    const requestId = await ask(store, d.id, [{ productId: plainId, deliveredQuantity: 1 }]);
    await decide(bakery, d.id, requestId).expect(200);
    expect(await onHand(plainShelf)).toBe(0);
    const moves = await store().get(`/market/stock/movements?product_id=${plainShelf}`).expect(200);
    expect(moves.body.items).toContainEqual(
      expect.objectContaining({
        kind: 'adjust',
        quantity: -3,
        shortQuantity: 3,
        reason: 'Delivery correction (Auto Stock In)',
      }),
    );
  });

  it('taken in by hand before the switch was on: corrected all the same', async () => {
    await settings(false);
    const start = await onHand(shelfId);
    const d = await deliver(ago(2), [{ productId: w.a.productId, name: 'Alpha Bread', n: 6 }]);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(start);
    await store().post(`/market/stock/receive-delivery/${d.id}`).send({ lines: [] }).expect(200);
    expect((await preview(d.id)).autoStockIn).toEqual({
      on: false,
      received: false,
      corrected: false,
    });
    await settings(true);
    const requestId = await ask(store, d.id, [{ productId: w.a.productId, deliveredQuantity: 2 }]);
    await decide(bakery, d.id, requestId).expect(200);
    expect(await onHand(shelfId)).toBe(start + 2);
    expect((await preview(d.id)).autoStockIn).toEqual({
      on: true,
      received: false,
      corrected: true,
    });
  });

  it('a rejected correction leaves stock as it is', async () => {
    const start = await onHand(shelfId);
    const d = await deliver(ago(1), [{ productId: w.a.productId, name: 'Alpha Bread', n: 4 }]);
    await store().post(`/deliveries/${d.id}/confirm`).expect(200);
    const requestId = await ask(store, d.id, [{ productId: w.a.productId, deliveredQuantity: 1 }]);
    await bakery()
      .post(`/deliveries/${d.id}/change-requests/${requestId}/decision`)
      .send({ decision: 'reject' })
      .expect(200);
    expect(await onHand(shelfId)).toBe(start + 4);
  });
});

/**
 * Decided 2026-12-13 (owner, issue #53): Auto Stock In is switched per supplier. A delivery goes
 * into stock by itself when the store-wide switch ("Auto Stock In for all suppliers") is on or its
 * own supplier's switch is on. Every supplier starts off; only store admins change it, audited.
 */
describe('Auto Stock In per supplier (decided 2026-12-13, #53)', () => {
  const BETA = '8801234500024';
  let betaShelf: string;
  const url = (supplierId: string) => `/market/stock/suppliers/${supplierId}/auto-stock-in`;
  const setSupplier = (supplierId: string, on: boolean) =>
    store().put(url(supplierId)).send({ on }).expect(200);
  const storeWide = (on: boolean) =>
    store().put('/market/stock/settings').send({ autoReceiveDeliveries: on }).expect(200);
  const suppliers = async () =>
    (
      (await store().get('/market/suppliers').expect(200)).body.items as {
        organization: { id: string };
        autoStockIn: boolean;
      }[]
    ).map((s) => [s.organization.id, s.autoStockIn] as const);
  const notices = async (deliveryId: string) =>
    (
      (await api.as(w.contractor.admin).get('/notifications').expect(200)).body.items as {
        type: string;
        payload: { deliveryId?: string };
      }[]
    ).filter((n) => n.type === 'stock.receive_needed' && n.payload.deliveryId === deliveryId);
  const beta = () => ({ productId: w.b.productId, name: 'Beta Bread', n: 0 });

  beforeAll(async () => {
    // The store also buys from Beta Bakery, which needs no acceptance (confirmed at once).
    const link = await store().post(`/organizations/${w.b.id}/applications`).expect(201);
    await api.as(w.b.admin, w.b.id).post(`/applications/${link.body.id}/approve`).expect(200);
    await api
      .as(w.b.admin, w.b.id)
      .post(`/market/products/${w.b.productId}/barcodes`)
      .send({ barcode: BETA })
      .expect(201);
    betaShelf = (
      await store()
        .post('/market/products')
        .send({ name: 'Beta loaf (shelf)', barcodes: [{ barcode: BETA }] })
        .expect(201)
    ).body.id;
    await storeWide(false);
  });

  it('every supplier starts off; only the store’s admins change one, audited', async () => {
    expect(await suppliers()).toEqual(
      expect.arrayContaining([
        [w.a.id, false],
        [w.b.id, false],
      ]),
    );
    const clerk = await api.hireEmployee(w.contractor.id, w.contractor.admin, 'Stock clerk');
    await api.as(clerk, w.contractor.id).put(url(w.a.id)).send({ on: true }).expect(403);
    await store().put(url(w.a.id)).send({}).expect(400);
    await store().put(url(w.a.id)).send({ on: 'yes' }).expect(400);
    await store()
      .put('/market/stock/suppliers/not-a-uuid/auto-stock-in')
      .send({ on: true })
      .expect(400);
    // Not a supplier of this store (a store it never asked, or a pending one): not found.
    const stranger = await api.register('Stranger Admin');
    const strangerId = await api.createOrganization(stranger, 'Stranger Bakery');
    await store().put(url(strangerId)).send({ on: true }).expect(404);
    // Another organization cannot read or change this store's switches.
    await api.as(w.a.admin, w.contractor.id).put(url(w.a.id)).send({ on: true }).expect(404);
    await api.as(w.b.admin, w.b.id).put(url(w.a.id)).send({ on: true }).expect(404);

    const r = await setSupplier(w.a.id, true);
    expect(r.body).toEqual({ supplierId: w.a.id, autoStockIn: true });
    // Turning one supplier on leaves the others as they were.
    expect(await suppliers()).toEqual(
      expect.arrayContaining([
        [w.a.id, true],
        [w.b.id, false],
      ]),
    );
    const audit = await auditFor(w.a.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(audit.find((a) => a.action === 'stock.supplier_auto_stock_in')).toMatchObject({
      actorId: w.contractor.admin.userId,
      before: { autoStockIn: false },
      after: { autoStockIn: true },
    });
  });

  it('A on, B off: A’s delivery goes in when accepted; B’s, confirmed at once, stays manual', async () => {
    const shelf = await onHand(shelfId);
    const loaf = await onHand(betaShelf);
    const fromA = await deliver(ago(20), [{ productId: w.a.productId, name: 'Alpha Bread', n: 2 }]);
    await store().post(`/deliveries/${fromA.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(shelf + 2);
    const fromB = await deliver(ago(20), [{ ...beta(), n: 3 }], w.b);
    expect(fromB.status).toBe('confirmed');
    expect(await onHand(betaShelf)).toBe(loaf);
    const auditB = await auditFor(fromB.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(auditB.map((a) => a.action)).not.toContain('stock.auto_receive');
    // The delivery screen says so for each supplier.
    const preview = async (id: string) =>
      (await store().get(`/market/stock/receive-delivery/${id}`).expect(200)).body.autoStockIn;
    expect(await preview(fromA.id)).toEqual({ on: true, received: true, corrected: false });
    expect(await preview(fromB.id)).toEqual({ on: false, received: false, corrected: false });
    // Taken in by hand as before.
    await store()
      .post(`/market/stock/receive-delivery/${fromB.id}`)
      .send({ lines: [] })
      .expect(200);
    expect(await onHand(betaShelf)).toBe(loaf + 3);
  });

  it('B on, A off: B’s delivery confirmed at once goes in; A’s accepted one does not', async () => {
    await setSupplier(w.a.id, false);
    await setSupplier(w.b.id, true);
    const shelf = await onHand(shelfId);
    const loaf = await onHand(betaShelf);
    const fromB = await deliver(ago(19), [{ ...beta(), n: 4 }], w.b);
    expect(fromB.status).toBe('confirmed');
    expect(await onHand(betaShelf)).toBe(loaf + 4);
    const fromA = await deliver(ago(19), [{ productId: w.a.productId, name: 'Alpha Bread', n: 5 }]);
    await store().post(`/deliveries/${fromA.id}/confirm`).expect(200);
    expect(await onHand(shelfId)).toBe(shelf);
  });

  it.each([
    [false, false, false, 18],
    [false, true, true, 17],
    [true, false, true, 16],
    [true, true, true, 15],
  ])('store-wide %s, supplier %s: taken in by itself %s', async (wide, sup, stocked, day) => {
    await storeWide(wide);
    await setSupplier(w.b.id, sup);
    const loaf = await onHand(betaShelf);
    const d = await deliver(ago(day), [{ ...beta(), n: 1 }], w.b);
    expect(d.status).toBe('confirmed');
    expect(await onHand(betaShelf)).toBe(loaf + (stocked ? 1 : 0));
  });

  it('a correction follows its supplier’s switch: on moves stock, off leaves it manual', async () => {
    await storeWide(false);
    await setSupplier(w.b.id, true);
    await setSupplier(w.a.id, false);
    const correct = async (
      who: () => ReturnType<typeof store>,
      decider: () => ReturnType<typeof store>,
      id: string,
      lines: { productId: string; deliveredQuantity: number }[],
    ) => {
      const asked = await who()
        .post(`/deliveries/${id}/change-requests`)
        .send({ lines, reason: 'Counted again' })
        .expect(201);
      await decider()
        .post(`/deliveries/${id}/change-requests/${asked.body.pendingChange.id}/decision`)
        .send({ decision: 'approve' })
        .expect(200);
    };
    const betaSeller = () => api.as(w.b.admin, w.b.id);

    // B on: taken in by itself at 6, corrected to 4.
    const loaf = await onHand(betaShelf);
    const fromB = await deliver(ago(14), [{ ...beta(), n: 6 }], w.b);
    expect(await onHand(betaShelf)).toBe(loaf + 6);
    await correct(store, betaSeller, fromB.id, [
      { productId: w.b.productId, deliveredQuantity: 4 },
    ]);
    expect(await onHand(betaShelf)).toBe(loaf + 4);
    const auditB = await auditFor(fromB.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(auditB.map((a) => a.action)).toContain('stock.auto_correct');

    // A off: taken in by hand at 6, corrected to 4: the stock stays for the store to fix.
    const shelf = await onHand(shelfId);
    const fromA = await deliver(ago(14), [{ productId: w.a.productId, name: 'Alpha Bread', n: 6 }]);
    await store().post(`/deliveries/${fromA.id}/confirm`).expect(200);
    await store()
      .post(`/market/stock/receive-delivery/${fromA.id}`)
      .send({ lines: [] })
      .expect(200);
    expect(await onHand(shelfId)).toBe(shelf + 6);
    await correct(store, bakery, fromA.id, [{ productId: w.a.productId, deliveredQuantity: 4 }]);
    expect(await onHand(shelfId)).toBe(shelf + 6);
    const auditA = await auditFor(fromA.id, {
      organizationId: w.contractor.id,
      userId: w.contractor.admin.userId,
    });
    expect(auditA.map((a) => a.action)).not.toContain('stock.auto_correct');
  });

  it('a line with no match: an on supplier asks the admins; an off supplier does nothing', async () => {
    const extra = (
      await api
        .as(w.b.admin, w.b.id)
        .post('/products')
        .send({ name: 'Beta roll', minutesPer10: 10, unitPrice: 800 })
        .expect(201)
    ).body.id as string;
    const lines = (n: number) => [
      { ...beta(), n },
      { productId: extra, name: 'Beta roll', n },
    ];
    const loaf = await onHand(betaShelf);
    // On: nothing is taken in and the admins are asked once.
    await setSupplier(w.b.id, true);
    const on = await deliver(ago(13), lines(2), w.b);
    expect(await onHand(betaShelf)).toBe(loaf);
    expect(await notices(on.id)).toHaveLength(1);
    // Off: no notice, nothing happens.
    await setSupplier(w.b.id, false);
    const off = await deliver(ago(12), lines(2), w.b);
    expect(await onHand(betaShelf)).toBe(loaf);
    expect(await notices(off.id)).toHaveLength(0);
  });
});
