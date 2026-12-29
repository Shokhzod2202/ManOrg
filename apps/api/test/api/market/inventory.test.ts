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
    // Two days ahead: orders for tomorrow close at 20:00 Seoul today (the default cut-off), so
    // tomorrow would fail when the suite runs late in the evening.
    const date = addDays(today(), 2);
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
    // Decided 2026-12-29 (owner): taken into stock, so it is sold again.
    await store()
      .put(`/market/products/${storeRiceId}/selling`)
      .send({ selling: false })
      .expect(200);
    await api
      .as(clerk, storeId)
      .post(`/market/stock/receive-delivery/${deliveryId}`)
      .send({
        lines: [
          { supplierProductId: riceId, productId: storeRiceId, expiresOn: addDays(today(), 2) },
        ],
      })
      .expect(200);
    expect(await onHand(store(), storeRiceId)).toMatchObject({ onHand: 7, sellingStopped: false });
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
    // Decided 2026-12-15: the shortfall is recorded, and the shelf stops at 0.
    expect((await onHand(store(), storeRiceId)).onHand).toBe(0);
  });

  it('an employee’s count waits for an admin, who approves it; audited (decided 2026-12-06)', async () => {
    const res = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: storeRiceId, counted: 4 }], note: 'Aisle 3' })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'pending', differences: 1, changed: [] });
    expect((await onHand(store(), storeRiceId)).onHand).toBe(0);
    // The clerk cannot approve; the clerk sees only their own counts.
    await api
      .as(clerk, storeId)
      .post(`/market/stock/counts/${res.body.id}/review`)
      .send({ approve: true })
      .expect(403);
    const mine = await api.as(clerk, storeId).get('/market/stock/counts').expect(200);
    expect(mine.body.items.map((c: { id: string }) => c.id)).toEqual([res.body.id]);
    const queue = await store().get('/market/stock/counts?status=pending').expect(200);
    expect(queue.body.items[0]).toMatchObject({
      id: res.body.id,
      note: 'Aisle 3',
      lines: [{ productId: storeRiceId, counted: 4, system: 0, difference: 4 }],
    });
    const ok = await store()
      .post(`/market/stock/counts/${res.body.id}/review`)
      .send({ approve: true })
      .expect(200);
    expect(ok.body.changed).toEqual([{ productId: storeRiceId, before: 0, counted: 4 }]);
    expect((await onHand(store(), storeRiceId)).onHand).toBe(4);
    await store()
      .post(`/market/stock/counts/${res.body.id}/review`)
      .send({ approve: true })
      .expect(409);
    const audit = await auditFor(res.body.id, {
      organizationId: storeId,
      userId: storeAdmin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['stock.count_submit', 'stock.count_approve']),
    );
  });

  it('approving keeps sales made since the count; rejecting needs a reason and changes nothing', async () => {
    const first = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: storeRiceId, counted: 5 }] })
      .expect(200);
    // One sold after counting: 4 -> 3. The count found one more than the app showed.
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: storeRiceId, quantity: 1 }] })
      .expect(200);
    await store()
      .post(`/market/stock/counts/${first.body.id}/review`)
      .send({ approve: true })
      .expect(200);
    expect((await onHand(store(), storeRiceId)).onHand).toBe(4);
    const second = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: storeRiceId, counted: 40 }] })
      .expect(200);
    await store()
      .post(`/market/stock/counts/${second.body.id}/review`)
      .send({ approve: false })
      .expect(400);
    await store()
      .post(`/market/stock/counts/${second.body.id}/review`)
      .send({ approve: false, note: 'Looks like a typo' })
      .expect(200);
    expect((await onHand(store(), storeRiceId)).onHand).toBe(4);
  });

  it('an admin’s count applies at once', async () => {
    const res = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: storeRiceId, counted: 4 }] })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'approved', changed: [] });
    expect((await onHand(store(), storeRiceId)).onHand).toBe(4);
  });

  it('each stock row carries its category and barcodes, for Count search and scan (decided 2026-12-09)', async () => {
    const rice = await store().get(`/market/products/${storeRiceId}`).expect(200);
    const cat = await store()
      .post('/market/product-categories')
      .send({ name: 'Grains' })
      .expect(201);
    await store()
      .patch(`/market/products/${storeRiceId}`)
      .set('If-Match', `"${rice.body.version}"`)
      .send({ typeId: cat.body.id })
      .expect(200);
    const row = (await store().get('/market/stock').expect(200)).body.items.find(
      (r: { productId: string }) => r.productId === storeRiceId,
    );
    expect(row).toMatchObject({ categoryId: cat.body.id, barcodes: ['8800000000011'] });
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
    // Two lot alerts, plus one daily near-expiry count for this store.
    expect(first).toBe(3);
    expect(await jobs.run('stock-expiry')).toBe(0);
    const inbox = await store().get('/notifications').expect(200);
    const types = inbox.body.items.map((n: { type: string }) => n.type);
    expect(types).toEqual(
      expect.arrayContaining(['stock.expiring', 'stock.expired', 'stock.near_expiry']),
    );
    expect(types.filter((t: string) => t === 'stock.near_expiry')).toHaveLength(1);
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

describe('matching a delivery by barcode (decided 2026-12-09)', () => {
  let bulgur: string;
  let sumac: string;
  let tea: string;
  let storeBulgur: string;
  let delivery: string;

  it('a delivered product goes to the store item with the same barcode, whatever its name', async () => {
    const make = (body: object) =>
      dist()
        .post('/market/products')
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    bulgur = await make({
      name: 'Baktat Coarse Bulgur 1kg',
      productCode: '10016',
      anchorPrice: 3000,
      barcodes: [{ barcode: '8690000100161' }],
    });
    sumac = await make({
      name: 'Sumac 200 g',
      packQuantity: 200,
      packUnit: 'g',
      anchorPrice: 5000,
      barcodes: [{ barcode: '8690000200222' }, { barcode: '8690000200239', unitsPerScan: 10 }],
    });
    tea = await make({ name: 'Loose tea', anchorPrice: 1000 });
    storeBulgur = (
      await store()
        .post('/market/products')
        .send({ name: 'Bulgur (shelf)', barcodes: [{ barcode: '8690000100161' }] })
        .expect(201)
    ).body.id;
    const date = addDays(today(), 3);
    const lines = [
      { productId: bulgur, quantity: 4 },
      { productId: sumac, quantity: 6 },
      { productId: tea, quantity: 2 },
    ];
    await store()
      .post('/orders')
      .send({ providerId: distId, deliveryDate: date, lines })
      .expect(201);
    const saved = await dist()
      .put(`/deliveries/${storeId}/${date}`)
      .send({
        lines: lines.map((l) => ({ productId: l.productId, deliveredQuantity: l.quantity })),
      })
      .expect(200);
    delivery = saved.body.id;
    await dist().post(`/deliveries/${delivery}/complete`).expect(200);

    const asClerk = await api
      .as(clerk, storeId)
      .get(`/market/stock/receive-delivery/${delivery}`)
      .expect(200);
    expect(asClerk.body.canCreate).toBe(false);
    const byName = Object.fromEntries(
      asClerk.body.lines.map((l: { productName: string }) => [l.productName, l]),
    );
    expect(byName['Baktat Coarse Bulgur 1kg'].match).toEqual({
      id: storeBulgur,
      name: 'Bulgur (shelf)',
      by: 'barcode',
    });
    expect(byName['Sumac 200 g']).toMatchObject({
      match: null,
      barcodes: ['8690000200222', '8690000200239'],
    });
    expect(byName['Loose tea'].match).toBeNull();
    // Only the store the delivery was made to can see it here.
    await dist().get(`/market/stock/receive-delivery/${delivery}`).expect(404);
  });

  it('only an admin may add a delivered product as a new item', async () => {
    await api
      .as(clerk, storeId)
      .post(`/market/stock/receive-delivery/${delivery}`)
      .send({
        lines: [
          { supplierProductId: sumac, create: true },
          { supplierProductId: tea, create: true },
        ],
      })
      .expect(403);
  });

  it('new items copy the supplier’s name, pack and barcodes; the bought price is kept', async () => {
    const res = await store()
      .post(`/market/stock/receive-delivery/${delivery}`)
      .send({
        lines: [
          { supplierProductId: sumac, create: true },
          { supplierProductId: tea, create: true },
        ],
      })
      .expect(200);
    expect(res.body).toEqual({ received: 3, created: 2 });
    expect((await onHand(store(), storeBulgur)).onHand).toBe(4);
    const found = await store().get('/market/products?q=8690000200239').expect(200);
    expect(found.body.items).toHaveLength(1);
    const item = found.body.items[0];
    expect(item).toMatchObject({ name: 'Sumac 200 g', packQuantity: 200, packUnit: 'g' });
    expect(
      item.barcodes.map((b: { barcode: string; unitsPerScan: number }) => [
        b.barcode,
        b.unitsPerScan,
      ]),
    ).toEqual([
      ['8690000200222', 1],
      ['8690000200239', 10],
    ]);
    expect((await onHand(store(), item.id)).onHand).toBe(6);
    const audit = await auditFor(item.id, { organizationId: storeId, userId: storeAdmin.userId });
    expect(audit.map((a) => a.action)).toEqual(['product.create']);
    // The store's own list flags the new tea item: it has no barcode.
    const cats = await store().get('/market/product-categories').expect(200);
    expect(cats.body.noBarcode).toBeGreaterThanOrEqual(1);
    const none = await store().get('/market/products?has_barcode=false').expect(200);
    expect(none.body.items.map((p: { name: string }) => p.name)).toContain('Loose tea');
    expect(none.body.items.map((p: { name: string }) => p.name)).not.toContain('Sumac 200 g');
    // Sold at the store's price: profit is that price without VAT minus the ₩5,000 paid.
    await store()
      .put(`/market/products/${item.id}/anchor-price`)
      .send({ unitPrice: 7000 })
      .expect(200);
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: item.id, quantity: 1 }] })
      .expect(200);
    const report = await store().get('/market/sales/report').expect(200);
    expect(report.body.products[0]).toMatchObject({
      name: 'Sumac 200 g',
      total: 7000,
      profit: 7000 - 636 - 5000,
    });
  });
});
