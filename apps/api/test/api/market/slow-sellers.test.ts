/** Decided 2026-12-30: margin per product in the sales report, and what hardly sells. */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { isSlow } from '../../../src/market/slow-sellers.service';
import { marginOf } from '../../../src/market/sales.service';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let clerk: Session;
let other: Session;
let storeId: string;
let otherId: string;
const ids: Record<string, string> = {};
const store = () => api.as(admin, storeId);
const today = localDate('Asia/Seoul');
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  other = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Clerk');
  const make = async (
    key: string,
    name: string,
    price: number,
    quantity: number,
    cost?: number,
  ) => {
    ids[key] = (
      await store().post('/market/products').send({ name, anchorPrice: price }).expect(201)
    ).body.id;
    await store()
      .post('/market/stock/receive')
      .send({
        lines: [{ productId: ids[key], quantity, ...(cost ? { unitCost: cost } : {}) }],
      })
      .expect(200);
  };
  await make('cola', 'Cola', 2200, 100, 1000);
  await make('jam', 'Fig jam', 5500, 20, 6000);
  await make('spice', 'Sumac', 3300, 30);
  await make('fresh', 'New tea', 4400, 40, 2000);
  // Everything but the tea was stocked 80 days ago.
  await asOwner({ organizationId: storeId, userId: admin.userId }, async (tx) => {
    await tx.$executeRaw`ALTER TABLE stock_movements DISABLE TRIGGER USER`;
    await tx.stockMovement.updateMany({
      where: { organizationId: storeId, productId: { not: ids.fresh } },
      data: { createdAt: ago(80) },
    });
    await tx.$executeRaw`ALTER TABLE stock_movements ENABLE TRIGGER USER`;
  });
  await store()
    .post('/market/stock/out')
    .send({
      kind: 'sale',
      soldAt: addDays(today, -3),
      lines: [
        { productId: ids.cola, quantity: 90 },
        { productId: ids.jam, quantity: 2 },
      ],
    })
    .expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('margin per product', () => {
  it('is profit without VAT as a percent of the sales, and can be below zero', async () => {
    const r = await store().get('/market/sales/breakdown?by=product').expect(200);
    const row = (key: string) => r.body.rows.find((x: { key: string }) => x.key === ids[key]);
    // 90 × 2,200 = 198,000; VAT 18,000 and 90,000 paid leave 90,000.
    expect(row('cola')).toMatchObject({ profit: 90_000, costedTotal: 198_000, margin: 45.5 });
    // 2 × 5,500 = 11,000; VAT 1,000 and 12,000 paid: 2,000 lost.
    expect(row('jam')).toMatchObject({ profit: -2000, margin: -18.2 });
    expect(marginOf(0, 0)).toBeNull();
  });
});

describe('slow sellers', () => {
  it('is slow when the shelf lasts more than 90 days or nothing sold', () => {
    expect(isSlow(10, 10, 90)).toBe(false);
    expect(isSlow(11, 10, 90)).toBe(true);
    expect(isSlow(11, 10, 45)).toBe(false);
    expect(isSlow(1, 0, 90)).toBe(true);
    expect(isSlow(0, 0, 90)).toBe(false);
  });

  it('lists them with the money in them, without new and stopped items', async () => {
    const r = await store().get('/market/sales/slow').expect(200);
    expect(r.body).toMatchObject({ days: 90, newDays: 30, value: 18 * 6000, uncosted: 1 });
    expect(r.body.items).toEqual([
      {
        productId: ids.jam,
        name: 'Fig jam',
        onHand: 18,
        sold: 2,
        lastSoldOn: addDays(today, -3),
        daysLeft: expect.any(Number),
        value: 108_000,
      },
      {
        productId: ids.spice,
        name: 'Sumac',
        onHand: 30,
        sold: 0,
        lastSoldOn: null,
        daysLeft: null,
        value: null,
      },
    ]);
    // 18 left at 2 in 80 days (81 when the day has just turned).
    expect(r.body.items[0].daysLeft).toBeGreaterThanOrEqual(720);
    expect(r.body.items[0].daysLeft).toBeLessThanOrEqual(738);
    await store()
      .put(`/market/products/${ids.spice}/selling`)
      .send({ selling: false })
      .expect((x) => expect([200, 204]).toContain(x.status));
    const after = await store().get('/market/sales/slow').expect(200);
    expect(after.body.items.map((i: { name: string }) => i.name)).toEqual(['Fig jam']);
  });

  it('is money, so for the store’s admins only, each store its own', async () => {
    await api.as(clerk, storeId).get('/market/sales/slow').expect(403);
    await api.as(other, storeId).get('/market/sales/slow').expect(404);
    const far = await api.as(other, otherId).get('/market/sales/slow').expect(200);
    expect(far.body).toEqual({ days: 90, newDays: 30, value: 0, uncosted: 0, items: [] });
  });
});
