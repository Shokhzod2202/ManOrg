/**
 * Decided 2026-12-09 (owner): a store's sales on Today, in money, from its "Sold" stock movements
 * valued at each item's price when sold.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { periodRanges } from '../../../src/market/sales.service';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let storeAdmin: Session;
let otherAdmin: Session;
let clerk: Session;
let storeId: string;
let otherId: string;
const store = () => api.as(storeAdmin, storeId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(storeAdmin, 'Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, storeAdmin, 'Clerk');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('periods', () => {
  it('compares today with yesterday, 7 days with the 7 before, and a month with the same days last month', () => {
    expect(periodRanges('today', '2026-12-09')).toEqual({
      current: { from: '2026-12-09', to: '2026-12-09' },
      previous: { from: '2026-12-08', to: '2026-12-08' },
    });
    expect(periodRanges('week', '2026-12-09')).toEqual({
      current: { from: '2026-12-03', to: '2026-12-09' },
      previous: { from: '2026-11-26', to: '2026-12-02' },
    });
    expect(periodRanges('month', '2026-03-31')).toEqual({
      current: { from: '2026-03-01', to: '2026-03-31' },
      previous: { from: '2026-02-01', to: '2026-02-28' },
    });
  });
});

describe('sales report', () => {
  it('values sales at the price when sold, ranks items, and leaves unpriced items out of money', async () => {
    const make = (body: object) =>
      store()
        .post('/market/products')
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    const cola = await make({ name: 'Cola 1.5 L', anchorPrice: 2500 });
    const bread = await make({ name: 'Bread', anchorPrice: 4000 });
    const loose = await make({ name: 'Loose candy' });
    await store()
      .post('/market/stock/receive')
      .send({
        lines: [
          { productId: cola, quantity: 20, unitCost: 1500 },
          { productId: bread, quantity: 10, unitCost: 2500 },
          { productId: loose, quantity: 10 },
        ],
      })
      .expect(200);
    // The clerk sells; only admins see money.
    await api
      .as(clerk, storeId)
      .post('/market/stock/out')
      .send({
        kind: 'sale',
        lines: [
          { productId: cola, quantity: 4 },
          { productId: bread, quantity: 3 },
          { productId: loose, quantity: 2 },
        ],
      })
      .expect(200);
    await api.as(clerk, storeId).get('/market/sales/report').expect(403);
    // Waste is not a sale.
    await store()
      .post('/market/stock/out')
      .send({ kind: 'waste', reason: 'Torn', lines: [{ productId: cola, quantity: 1 }] })
      .expect(200);
    // A new price applies to later sales only.
    await store()
      .put(`/market/products/${cola}/anchor-price`)
      .send({ unitPrice: 3000 })
      .expect(200);
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: cola, quantity: 2 }] })
      .expect(200);

    const res = await store().get('/market/sales/report?period=today').expect(200);
    const today = localDate('Asia/Seoul');
    expect(res.body).toMatchObject({
      period: 'today',
      from: today,
      to: today,
      total: 4 * 2500 + 3 * 4000 + 2 * 3000,
      units: 11,
      unpricedUnits: 2,
      // Profit: price without the 10% VAT inside it, minus what was paid.
      // Cola 10,000 − 909 − 6,000; bread 12,000 − 1,091 − 7,500; cola 6,000 − 545 − 3,000.
      vat: 909 + 1091 + 545,
      cost: 6000 + 7500 + 3000,
      costedTotal: 28000,
      profit: 3091 + 3409 + 2455,
      uncostedUnits: 0,
      previous: { total: 0, units: 0, profit: 0 },
    });
    expect(res.body.products[0]).toMatchObject({ name: 'Cola 1.5 L', profit: 3091 + 2455 });
    expect(res.body.products.map((p: { name: string }) => p.name)).toEqual([
      'Cola 1.5 L',
      'Bread',
      'Loose candy',
    ]);
    expect(res.body.days).toHaveLength(7);
    expect(res.body.days.at(-1)).toEqual({ date: today, total: 28000, units: 11, profit: 8955 });
    expect(res.body.days[0].date).toBe(addDays(today, -6));

    const week = await store().get('/market/sales/report?period=week').expect(200);
    expect(week.body.total).toBe(28000);
    const month = await store().get('/market/sales/report?period=month').expect(200);
    expect(month.body.from).toBe(`${today.slice(0, 8)}01`);
    expect(month.body.days.at(-1).total).toBe(28000);

    // Another store sees only its own (nothing).
    const other = await api.as(otherAdmin, otherId).get('/market/sales/report').expect(200);
    expect(other.body).toMatchObject({ total: 0, units: 0, products: [] });
    await store().get('/market/sales/report?period=year').expect(400);
  });
});
