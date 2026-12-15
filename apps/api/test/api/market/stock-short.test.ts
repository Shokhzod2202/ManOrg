/**
 * Decided 2026-12-15: a sale never drives stock below 0. The sale keeps its full
 * quantity and price (revenue and cost unchanged). short_quantity is what was
 * not on the shelf. A count clears the needs-count flag. A refund puts back
 * only the units that actually left.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, PNG, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let clerk: Session;
let client: Session;
let storeId: string;
let milk: string;

const store = () => api.as(admin, storeId);
const onHand = async (productId: string) => {
  const row = (await store().get('/market/stock').expect(200)).body.items.find(
    (i: { productId: string }) => i.productId === productId,
  );
  return row as {
    onHand: number;
    needsCount: boolean;
    lots: { quantity: number }[];
  };
};

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Stock Admin');
  storeId = await api.createOrganization(admin, 'Corner Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Clerk');
  milk = (
    await store()
      .post('/market/products')
      .send({
        name: 'Milk 1 L',
        anchorPrice: 1100,
        barcodes: [{ barcode: '8801111222333' }],
      })
      .expect(201)
  ).body.id;
  await store()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: milk, quantity: 4, unitCost: 400 }] })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('a sale stops at 0', () => {
  it('records the full sale and the short, and does not open a negative lot', async () => {
    const res = await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: milk, quantity: 10, unitPrice: 1100 }] })
      .expect(200);
    expect(res.body.short).toEqual([{ productId: milk, short: 6 }]);
    const row = await onHand(milk);
    expect(row.onHand).toBe(0);
    expect(row.needsCount).toBe(true);
    expect(row.lots.every((l) => l.quantity >= 0)).toBe(true);

    const moves = await store().get(`/market/stock/movements?product_id=${milk}`).expect(200);
    const sale = moves.body.items.filter((m: { kind: string }) => m.kind === 'sale');
    expect(sale.reduce((n: number, m: { quantity: number }) => n + m.quantity, 0)).toBe(-10);
    expect(
      sale.reduce(
        (n: number, m: { shortQuantity: number | null }) => n + (m.shortQuantity ?? 0),
        0,
      ),
    ).toBe(6);

    const lots = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findMany({ where: { productId: milk } }),
    );
    expect(lots.every((l) => l.quantity >= 0)).toBe(true);
    expect(lots.some((l) => l.quantity < 0)).toBe(false);
  });

  it('keeps revenue and cost on the full quantity, including the short part', async () => {
    const res = await store().get('/market/sales/report?period=today').expect(200);
    // 10 × 1,100. VAT is 10 of every 110. Cost is the last bought price × 10, short included.
    expect(res.body.units).toBe(10);
    expect(res.body.total).toBe(11_000);
    expect(res.body.cost).toBe(4_000);
    expect(res.body.vat).toBe(1_000);
    expect(res.body.profit).toBe(6_000);
  });

  it('tells the scan lookup that the product needs a count', async () => {
    const hit = await store().get('/market/barcodes/8801111222333').expect(200);
    expect(hit.body.needsCount).toBe(true);
    expect(hit.body.product.id).toBe(milk);
  });

  it('a logged count clears the flag, and a later short sets it again', async () => {
    const same = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: milk, counted: 0 }] })
      .expect(200);
    expect(same.body.status).toBe('approved');
    expect((await onHand(milk)).needsCount).toBe(false);

    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: milk, quantity: 1 }] })
      .expect(200);
    expect((await onHand(milk)).needsCount).toBe(true);

    const pending = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: milk, counted: 2 }] })
      .expect(200);
    expect(pending.body.status).toBe('pending');
    expect((await onHand(milk)).onHand).toBe(0);
    expect((await onHand(milk)).needsCount).toBe(false);

    await store()
      .post(`/market/stock/counts/${pending.body.id}/review`)
      .send({ approve: false, note: 'Count it again' })
      .expect(200);
    expect((await onHand(milk)).needsCount).toBe(true);

    const applied = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: milk, counted: 7 }] })
      .expect(200);
    expect(applied.body.status).toBe('approved');
    expect(applied.body.changed).toEqual([{ productId: milk, before: 0, counted: 7 }]);
    const row = await onHand(milk);
    expect(row.onHand).toBe(7);
    expect(row.needsCount).toBe(false);
  });

  it('takes soonest-expiry lots down to 0 and puts the short on the last slice', async () => {
    const dates = (
      await store().post('/market/products').send({ name: 'Dates', anchorPrice: 500 }).expect(201)
    ).body.id as string;
    await store()
      .post('/market/stock/receive')
      .send({
        lines: [
          { productId: dates, quantity: 2, expiresOn: '2026-01-15', unitCost: 100 },
          { productId: dates, quantity: 3, expiresOn: '2026-06-01', unitCost: 100 },
        ],
      })
      .expect(200);
    const res = await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: dates, quantity: 10 }] })
      .expect(200);
    expect(res.body.short).toEqual([{ productId: dates, short: 5 }]);
    expect((await onHand(dates)).onHand).toBe(0);
    const moves = (
      await store().get(`/market/stock/movements?product_id=${dates}`).expect(200)
    ).body.items.filter((m: { kind: string }) => m.kind === 'sale');
    expect(moves).toHaveLength(2);
    expect(moves).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ quantity: -2, shortQuantity: null }),
        expect.objectContaining({ quantity: -8, shortQuantity: 5 }),
      ]),
    );
  });

  it('leaves an existing negative lot untouched', async () => {
    const before = await asOwner({ organizationId: storeId, userId: admin.userId }, async (tx) => {
      const lot = await tx.stockLot.findFirstOrThrow({
        where: { productId: milk, quantity: { gt: 0 } },
      });
      return tx.stockLot.update({ where: { id: lot.id }, data: { quantity: -4 } });
    });
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: milk, quantity: 3 }] })
      .expect(200);
    const after = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findUniqueOrThrow({ where: { id: before.id } }),
    );
    expect(after.quantity).toBe(-4);
    const created = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findMany({ where: { productId: milk, quantity: { lt: 0 } } }),
    );
    expect(created).toEqual([expect.objectContaining({ id: before.id, quantity: -4 })]);
  });
});

describe('a refund returns only the stock that left', () => {
  it('puts back the units that left, not the short, and the sale still nets to zero', async () => {
    const imageKey = (
      await store().post('/market/product-images').attach('file', PNG, 'p.png').expect(201)
    ).body.imageKey as string;
    const juice = (
      await store()
        .post('/market/products')
        .send({
          name: 'Juice',
          anchorPrice: 2000,
          imageKey,
          barcodes: [{ barcode: '8801111222444' }],
        })
        .expect(201)
    ).body.id as string;
    await store()
      .put('/checkout/menu')
      .send({ productIds: [juice] })
      .expect(200);
    await store()
      .post('/market/stock/receive')
      .send({ lines: [{ productId: juice, quantity: 3, unitCost: 800 }] })
      .expect(200);

    const signed = await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({
        name: 'Shopper',
        email: 'shopper.short@client.test',
        password: 'Password123!',
        phone: '010-2222-3344',
      })
      .expect(201);
    client = {
      userId: signed.body.user.id,
      email: 'shopper.short@client.test',
      name: 'Shopper',
      accessToken: signed.body.tokens.accessToken,
      refreshToken: signed.body.tokens.refreshToken,
    };
    const link = await store().post('/checkout/link').expect(201);
    await api
      .as(client)
      .post(`/client/join/${storeId}/${link.body.link.token}`)
      .send({})
      .expect(200);
    await store()
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Corner Mart',
        autoApproveTransfers: true,
      })
      .expect(200);
    await api
      .as(client)
      .post(`/client/stores/${storeId}/basket/lines`)
      .send({ productId: juice, quantity: 8 })
      .expect(201);
    const paid = await api
      .as(client)
      .post(`/client/stores/${storeId}/basket/pay`)
      .send({})
      .expect(200);
    const purchaseId = paid.body.purchase.id as string;
    const sent = await api
      .as(client)
      .post(`/client/purchases/${purchaseId}/sent`)
      .field('senderName', 'KIM TEST')
      .attach('proof', PNG, 'transfer.png')
      .expect(200);
    expect(sent.body.purchase.status).toBe('paid');
    expect((await onHand(juice)).onHand).toBe(0);

    await store()
      .post(`/checkout/purchases/${purchaseId}/refund`)
      .send({ reason: 'Changed mind' })
      .expect(200);
    // 3 left the shelf, 5 never did. The refund puts 3 back, not 8.
    expect((await onHand(juice)).onHand).toBe(3);
    const report = await store().get('/market/sales/report?period=today').expect(200);
    const juiceUnits = (
      report.body.products as { productId: string; units: number; total: number }[]
    ).find((p) => p.productId === juice);
    expect(juiceUnits).toMatchObject({ units: 0, total: 0 });
  });
});
