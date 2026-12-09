/**
 * Decided 2026-12-10 (owner: "How much worth products do I have? Which items are running out, what
 * should we order? I can't even search my product"): the stock status (worth, running out, to
 * order) and a search that forgives how people type on a phone.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { fold, matchesSearch } from '../../../src/market/search-text';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let clerk: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
const ids: Record<string, string> = {};
const store = () => api.as(admin, storeId);
const today = localDate('Asia/Seoul');

interface Item {
  productId: string;
  state: string;
  onHand: number;
  perDay: number;
  daysLeft: number | null;
  suggest: number;
  suggestBoxes: number | null;
  price: number | null;
  valueAtCost: number | null;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Clerk');
  const make = async (key: string, body: object) => {
    ids[key] = await store()
      .post('/market/products')
      .send(body)
      .expect(201)
      .then((r) => r.body.id as string);
  };
  await make('cola', { name: 'Cola 1.5 L', anchorPrice: 2000, productCode: 'COLA-1' });
  await make('bread', { name: 'Bread', anchorPrice: 4000 });
  await make('beef', { name: 'Beef leg' });
  await make('milk', { name: 'Milk', anchorPrice: 3000, caseQuantity: 6 });
  await make('rice', { name: 'Rice 5 kg', anchorPrice: 30000 });
  await make('non', { name: "(RS) Go'shtli Non 1 kg", anchorPrice: 5000 });
  await store()
    .post('/market/stock/receive')
    .send({
      lines: [
        { productId: ids.cola, quantity: 100, unitCost: 1000 },
        { productId: ids.bread, quantity: 10, unitCost: 2500 },
        { productId: ids.beef, quantity: 10 },
        { productId: ids.milk, quantity: 14, unitCost: 2000 },
      ],
    })
    .expect(200);
  const sell = (soldAt: string, lines: object[]) =>
    store().post('/market/stock/out').send({ kind: 'sale', soldAt, lines }).expect(200);
  // One sale 40 days back: the averages use the full 28 days.
  await sell(addDays(today, -40), [{ productId: ids.cola, quantity: 1 }]);
  await sell(addDays(today, -3), [
    { productId: ids.cola, quantity: 28 },
    { productId: ids.bread, quantity: 9 },
    { productId: ids.milk, quantity: 14 },
  ]);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('stock status', () => {
  const byId = (items: Item[], key: string) => items.find((i) => i.productId === ids[key])!;

  it('says what is running out, what is out and what to order', async () => {
    const r = await store().get('/market/stock/status').expect(200);
    const items = r.body.items as Item[];
    expect(r.body).toMatchObject({ cover: 14, lowDays: 7, salesDays: 28, money: true });
    // 28 sold in 28 days, 71 left: fine for 71 days.
    expect(byId(items, 'cola')).toMatchObject({
      state: 'ok',
      onHand: 71,
      perDay: 1,
      daysLeft: 71,
      suggest: 0,
    });
    // 9 sold, 1 left: about 3 days left, order enough for 14 days.
    expect(byId(items, 'bread')).toMatchObject({
      state: 'low',
      onHand: 1,
      daysLeft: 3,
      suggest: 4,
    });
    // All 14 sold: out; 0.5 a day for 14 days is 7, in boxes of 6: 2 boxes.
    expect(byId(items, 'milk')).toMatchObject({
      state: 'out',
      onHand: 0,
      suggest: 7,
      suggestBoxes: 2,
    });
    expect(byId(items, 'beef')).toMatchObject({ state: 'not_selling', onHand: 10, suggest: 0 });
    expect(byId(items, 'rice')).toMatchObject({ state: 'not_stocked', onHand: 0, suggest: 0 });
    expect(r.body.summary).toMatchObject({
      products: 6,
      inStock: 3,
      units: 82,
      out: 1,
      low: 1,
      notSelling: 1,
      notStocked: 2,
      toOrder: 2,
      neverStocked: false,
    });
  });

  it('says what the stock is worth at cost and at shelf price', async () => {
    const r = await store().get('/market/stock/status').expect(200);
    expect(r.body.summary).toMatchObject({
      valueAtCost: 71 * 1000 + 1 * 2500,
      valueAtPrice: 71 * 2000 + 1 * 4000,
      uncostedUnits: 10, // the beef has no bought price
      unpricedUnits: 10, // nor a shelf price
    });
  });

  it('lists only what to order when asked, still counting everything', async () => {
    const r = await store().get('/market/stock/status?only=to_order').expect(200);
    expect(r.body.items.map((i: Item) => i.productId).sort()).toEqual([ids.bread, ids.milk].sort());
    expect(r.body.summary.products).toBe(6);
  });

  it('orders for longer when asked', async () => {
    const r = await store().get('/market/stock/status?cover=28').expect(200);
    expect(byId(r.body.items, 'milk')).toMatchObject({ suggest: 14, suggestBoxes: 3 });
    await store().get('/market/stock/status?cover=0').expect(400);
  });

  it('shows staff the units, not the money', async () => {
    const r = await api.as(clerk, storeId).get('/market/stock/status').expect(200);
    expect(r.body.money).toBe(false);
    expect(r.body.summary.valueAtCost).toBeNull();
    expect(byId(r.body.items, 'cola')).toMatchObject({
      price: null,
      valueAtCost: null,
      state: 'ok',
    });
  });

  it('shows another store none of these, and says it was never stocked', async () => {
    const r = await api.as(otherAdmin, otherId).get('/market/stock/status').expect(200);
    expect(r.body.items).toEqual([]);
    expect(r.body.summary).toMatchObject({ products: 0, neverStocked: true });
  });
});

describe('forgiving search', () => {
  it('ignores case, apostrophe kind, spaces and word order', () => {
    expect(fold("Go'shtli")).toBe('goshtli');
    const name = ["(RS) Go'shtli Non 1 kg"];
    for (const q of [
      'go’shtli',
      'GOʻSHTLI',
      'goshtli',
      'non goshtli',
      '1kg',
      'rs non',
      'Go`shtli non',
    ])
      expect(matchesSearch(q, name)).toBe(true);
    expect(matchesSearch('beef', name)).toBe(false);
    expect(matchesSearch('non beef', name)).toBe(false);
  });

  it('finds stock and products typed the phone way', async () => {
    const stock = (q: string) =>
      store()
        .get(`/market/stock?q=${encodeURIComponent(q)}`)
        .expect(200)
        .then((r) => r.body.items.map((i: { name: string }) => i.name));
    expect(await stock('go’shtli')).toEqual(["(RS) Go'shtli Non 1 kg"]);
    expect(await stock('1.5l cola')).toEqual(['Cola 1.5 L']);
    expect(await stock('cola-1')).toEqual(['Cola 1.5 L']);
    const products = await store()
      .get(`/market/products?q=${encodeURIComponent('non go’shtli')}`)
      .expect(200);
    expect(products.body.items.map((i: { name: string }) => i.name)).toEqual([
      "(RS) Go'shtli Non 1 kg",
    ]);
    expect(products.body.total).toBe(1);
  });
});
