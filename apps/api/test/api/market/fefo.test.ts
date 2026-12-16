/**
 * Every stock deduction goes through takeStock, soonest expiry first, lots with no
 * expiry date last. A named lot is the one exception: that lot only.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { TOOLS } from '../../../src/mcp/tools';
import { Api, createTestApp, PNG, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let storeAdmin: Session;
let clerk: Session;
let distAdmin: Session;
let client: Session;
let storeId: string;
let distId: string;
let seq = 0;

const today = () => localDate('Asia/Seoul');
const store = () => api.as(storeAdmin, storeId);
const dist = () => api.as(distAdmin, distId);

interface Lot {
  id: string;
  quantity: number;
  expiresOn: string | null;
}

async function lotsOf(as: ReturnType<typeof store>, productId: string): Promise<Lot[]> {
  const row = (await as.get('/market/stock').expect(200)).body.items.find(
    (i: { productId: string }) => i.productId === productId,
  );
  return row.lots as Lot[];
}

function qty(lots: Lot[], expiresOn: string | null): number {
  return lots.filter((l) => l.expiresOn === expiresOn).reduce((n, l) => n + l.quantity, 0);
}

/** No-expiry lot first (oldest), then a far date, then the soonest date. */
async function seed(as: ReturnType<typeof store>, name: string) {
  seq += 1;
  const soon = addDays(today(), 2);
  const far = addDays(today(), 40);
  const id = (
    await as
      .post('/market/products')
      .send({
        name,
        anchorPrice: 1000,
        barcodes: [{ barcode: `8802${String(seq).padStart(9, '0')}` }],
      })
      .expect(201)
  ).body.id as string;
  const receive = (line: object) =>
    as
      .post('/market/stock/receive')
      .send({ lines: [{ productId: id, quantity: 1, ...line }] })
      .expect(200);
  await receive({ quantity: 4 });
  await receive({ quantity: 5, expiresOn: far });
  await receive({ quantity: 2, expiresOn: soon });
  return { id, soon, far, barcode: `8802${String(seq).padStart(9, '0')}` };
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  storeAdmin = await api.register('Fefo Admin');
  distAdmin = await api.register('Fefo Dist');
  storeId = await api.createOrganization(storeAdmin, 'Fefo Mart', 'contractor');
  distId = await api.createOrganization(distAdmin, 'Fefo Wholesale', 'distributor');
  clerk = await api.hireEmployee(storeId, storeAdmin, 'Fefo Clerk');
  const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
  await dist().post(`/applications/${applied.body.id}/approve`).expect(200);
  client = await (async () => {
    const res = await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({
        name: 'Fefo Shopper',
        email: 'fefo.shopper@client.test',
        password: 'Password123!',
        phone: '010-2468-1357',
      })
      .expect(201);
    return {
      userId: res.body.user.id as string,
      email: 'fefo.shopper@client.test',
      name: 'Fefo Shopper',
      accessToken: res.body.tokens.accessToken as string,
      refreshToken: res.body.tokens.refreshToken as string,
    };
  })();
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('FEFO: soonest expiry first, no expiry last', () => {
  it('maps MCP record_stock_out onto the same sale, and names a lot only when given', () => {
    const tool = TOOLS.find((t) => t.name === 'record_stock_out')!;
    const product = '11111111-1111-4111-8111-111111111111';
    const lot = '22222222-2222-4222-8222-222222222222';
    const open = tool.call({ kind: 'sale', lines: [{ product_id: product, quantity: 1 }] });
    expect(open).toMatchObject({ method: 'POST', path: '/market/stock/out' });
    expect((open.body as { lines: { lotId?: string }[] }).lines[0]?.lotId).toBeUndefined();
    const named = tool.call({
      kind: 'waste',
      lines: [{ product_id: product, quantity: 1, lot_id: lot }],
    });
    expect((named.body as { lines: { lotId?: string }[] }).lines[0]?.lotId).toBe(lot);
    const list = TOOLS.find((t) => t.name === 'expiring_stock')!;
    expect(list.call({}).query).toEqual({});
    expect(list.call({ days: 3 }).query).toEqual({ days: 3 });
  });

  it('a sale (Scan card Sold) takes the soonest lot, not the one received first', async () => {
    const p = await seed(store(), 'Sale milk');
    await api
      .as(clerk, storeId)
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: p.id, quantity: 1 }] })
      .expect(200);
    const lots = await lotsOf(store(), p.id);
    expect(qty(lots, p.soon)).toBe(1);
    expect(qty(lots, p.far)).toBe(5);
    expect(qty(lots, null)).toBe(4);
  });

  it('a POS import takes the soonest lot, and the same import key changes nothing', async () => {
    const p = await seed(store(), 'POS milk');
    const body = {
      kind: 'sale',
      // Yesterday morning: today's 09:00 is still in the future before 09:00 in Seoul.
      soldAt: `${addDays(today(), -1)} 09:00`,
      importKey: `pos-${p.id}`,
      lines: [{ productId: p.id, quantity: 1, unitPrice: 1000 }],
    };
    const first = await store().post('/market/stock/out').send(body).expect(200);
    expect(first.body.duplicate).toBe(false);
    const again = await store().post('/market/stock/out').send(body).expect(200);
    expect(again.body).toMatchObject({ duplicate: true, recorded: 0 });
    const lots = await lotsOf(store(), p.id);
    expect(qty(lots, p.soon)).toBe(1);
    expect(qty(lots, null)).toBe(4);
  });

  it('a write-off with no lot takes the soonest lot', async () => {
    const p = await seed(store(), 'Waste milk');
    await store()
      .post('/market/stock/out')
      .send({
        kind: 'waste',
        reason: 'Sour',
        lines: [{ productId: p.id, quantity: 1 }],
      })
      .expect(200);
    const lots = await lotsOf(store(), p.id);
    expect(qty(lots, p.soon)).toBe(1);
    expect(qty(lots, p.far)).toBe(5);
    expect(qty(lots, null)).toBe(4);
  });

  it('a write-off of a named lot leaves a sooner lot alone', async () => {
    const p = await seed(store(), 'Named lot');
    const lots = await lotsOf(store(), p.id);
    const far = lots.find((l) => l.expiresOn === p.far)!;
    await store()
      .post('/market/stock/out')
      .send({
        kind: 'waste',
        reason: 'Dented',
        lines: [{ productId: p.id, quantity: 3, lotId: far.id }],
      })
      .expect(200);
    const after = await lotsOf(store(), p.id);
    expect(qty(after, p.far)).toBe(2);
    expect(qty(after, p.soon)).toBe(2);
    expect(qty(after, null)).toBe(4);
  });

  it('a negative correction takes the soonest lot', async () => {
    const p = await seed(store(), 'Adjust milk');
    await store()
      .post('/market/stock/adjust')
      .send({ productId: p.id, quantity: -1, reason: 'Dropped' })
      .expect(200);
    const lots = await lotsOf(store(), p.id);
    expect(qty(lots, p.soon)).toBe(1);
    expect(qty(lots, p.far)).toBe(5);
    expect(qty(lots, null)).toBe(4);
  });

  it('a count that lowers on-hand takes the soonest lot', async () => {
    const p = await seed(store(), 'Count milk');
    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: p.id, counted: 10 }] })
      .expect(200);
    const lots = await lotsOf(store(), p.id);
    expect(qty(lots, p.soon)).toBe(1);
    expect(qty(lots, p.far)).toBe(5);
    expect(qty(lots, null)).toBe(4);
  });

  it('a sale larger than the shelf stops at 0 and records the short on the last, undated lot', async () => {
    const p = await seed(store(), 'Short milk');
    const res = await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: p.id, quantity: 20 }] })
      .expect(200);
    expect(res.body.short).toEqual([{ productId: p.id, short: 9 }]);
    const row = (await store().get('/market/stock').expect(200)).body.items.find(
      (i: { productId: string }) => i.productId === p.id,
    );
    expect(row.onHand).toBe(0);
    expect(row.needsCount).toBe(true);
    expect(row.lots.every((l: Lot) => l.quantity >= 0)).toBe(true);
    const moves = await store().get(`/market/stock/movements?product_id=${p.id}`).expect(200);
    const short = moves.body.items.find(
      (m: { kind: string; shortQuantity: number | null }) =>
        m.kind === 'sale' && (m.shortQuantity ?? 0) > 0,
    );
    expect(short).toMatchObject({ expiresOn: null, shortQuantity: 9 });
  });

  it('a completed delivery takes the soonest lot, and the undated lot last', async () => {
    const p = await seed(dist(), 'Delivery rice');
    const date = addDays(today(), 2);
    await store()
      .post('/orders')
      .send({
        providerId: distId,
        deliveryDate: date,
        lines: [{ productId: p.id, quantity: 1 }],
      })
      .expect(201);
    const saved = await dist()
      .put(`/deliveries/${storeId}/${date}`)
      .send({ lines: [{ productId: p.id, deliveredQuantity: 1 }] })
      .expect(200);
    await dist().post(`/deliveries/${saved.body.id}/complete`).expect(200);
    const lots = await lotsOf(dist(), p.id);
    expect(qty(lots, p.soon)).toBe(1);
    expect(qty(lots, p.far)).toBe(5);
    expect(qty(lots, null)).toBe(4);
  });

  it('handheld checkout approval takes the soonest lot', async () => {
    const p = await seed(store(), 'Checkout cola');
    await store()
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Fefo Mart',
        autoApproveTransfers: false,
        // This test scans from anywhere; the in-store rule has its own tests (decided 2026-12-16).
        scanAnywhere: true,
      })
      .expect(200);
    const link = (await store().post('/checkout/link').expect(201)).body.link.token as string;
    await api.as(client).post(`/client/join/${storeId}/${link}`).send({}).expect(200);
    await api
      .as(client)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ code: p.barcode })
      .expect(201);
    const paid = (
      await api.as(client).post(`/client/stores/${storeId}/basket/pay`).send({}).expect(200)
    ).body;
    const purchaseId = paid.purchase.id as string;
    await api
      .as(client)
      .post(`/client/purchases/${purchaseId}/sent`)
      .field('senderName', 'FEFO SHOPPER')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    await store()
      .post(`/checkout/purchases/${purchaseId}/review`)
      .send({ decision: 'approve' })
      .expect(200);
    const lots = await lotsOf(store(), p.id);
    expect(qty(lots, p.soon)).toBe(1);
    expect(qty(lots, p.far)).toBe(5);
    expect(qty(lots, null)).toBe(4);
  });
});
