/**
 * Decided 2026-12-30: the next orders prepared from what is running out, by supplier, and the
 * notice when items start to run out. Reading only: nothing is saved or ordered by itself.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { OrderSuggestionsService } from '../../../src/market/order-suggestions.service';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let dist: Session;
let dist2: Session;
let shop: Session;
let other: Session;
let clerk: Session;
let distId: string;
let dist2Id: string;
let shopId: string;
let otherId: string;
let manualId: string;
let breadItem: string;
const own: Record<string, string> = {};
const theirs: Record<string, string> = {};
const store = () => api.as(shop, shopId);
const today = localDate('Asia/Seoul');
const at = (time: string) => new Date(`${today}T${time}:00+09:00`);

interface Suggested {
  suppliers: {
    supplier: { id: string; name: string; manual: boolean };
    lines: { productId: string; storeName: string; need: number; quantity: number; why: string }[];
  }[];
  noSupplier: { name: string; need: number }[];
  onTheWay: number;
}
const suggested = async (cover = 14) =>
  (await store().get(`/market/order-drafts/suggested?cover=${cover}`).expect(200))
    .body as Suggested;
const line = (s: Suggested, name: string) =>
  s.suppliers
    .flatMap((g) => g.lines.map((l) => ({ ...l, from: g.supplier.name })))
    .find((l) => l.storeName === name);

const product = async (s: Session, orgId: string, body: object) =>
  (await api.as(s, orgId).post('/market/products').send(body).expect(201)).body.id as string;
const code = (n: number) => ({ barcodes: [{ barcode: `880000000000${n}` }] });

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  dist = await api.register('Dist One');
  dist2 = await api.register('Dist Two');
  shop = await api.register('Shop Owner');
  other = await api.register('Other Shop');
  distId = await api.createOrganization(dist, 'Olive House', 'distributor');
  dist2Id = await api.createOrganization(dist2, 'Food Link', 'distributor');
  shopId = await api.createOrganization(shop, 'Corner Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Far Mart', 'contractor');
  clerk = await api.hireEmployee(shopId, shop, 'Clerk');
  for (const [s, id] of [
    [dist, distId],
    [dist2, dist2Id],
  ] as const) {
    const applied = await store().post(`/organizations/${id}/applications`).expect(201);
    await api.as(s, id).post(`/applications/${applied.body.id}/approve`).expect(200);
  }
  own.olives = await product(shop, shopId, { name: 'Olives', ...code(1) });
  own.bread = await product(shop, shopId, { name: 'Bread', ...code(2) });
  own.salt = await product(shop, shopId, { name: 'Salt', ...code(3) });
  own.cola = await product(shop, shopId, { name: 'Cola', ...code(4) });
  const sells = (name: string, price: number, n: number, more: object = {}) => ({
    name,
    halalStatus: 'halal',
    anchorPrice: price,
    ...code(n),
    ...more,
  });
  theirs.olives = await product(dist, distId, sells('Olives 170 g', 3000, 1, { caseQuantity: 12 }));
  theirs.olives2 = await product(dist2, dist2Id, sells('Ripe olives', 2800, 1));
  manualId = (
    await store().post('/market/custom-suppliers').send({ name: 'KB Bakery' }).expect(201)
  ).body.id;
  breadItem = (
    await store()
      .post(`/market/custom-suppliers/${manualId}/items`)
      .send({ productId: own.bread, unit: 'box', unitsPerBox: 10, price: 20_000 })
      .expect(201)
  ).body.id;
  await store()
    .post('/market/stock/receive')
    .send({
      lines: [
        { productId: own.olives, quantity: 30 },
        { productId: own.bread, quantity: 30 },
        { productId: own.salt, quantity: 30 },
        { productId: own.cola, quantity: 300 },
      ],
    })
    .expect(200);
  const sell = (soldAt: string, lines: object[]) =>
    store().post('/market/stock/out').send({ kind: 'sale', soldAt, lines }).expect(200);
  await sell(addDays(today, -40), [{ productId: own.cola, quantity: 1 }]);
  // One a day: 28 sold in 28 days, 2 left, so 14 days need 12 more.
  await sell(addDays(today, -3), [
    { productId: own.olives, quantity: 28 },
    { productId: own.bread, quantity: 28 },
    { productId: own.salt, quantity: 28 },
  ]);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('what to order next, by supplier', () => {
  it('takes the cheapest supplier, a Manual one in its boxes, and says what nobody sells', async () => {
    const s = await suggested();
    expect(line(s, 'Olives')).toMatchObject({
      from: 'Food Link',
      productId: theirs.olives2,
      need: 12,
      quantity: 12,
      step: 1,
      unit: null,
      unitPrice: 2800,
      why: 'cheapest',
    });
    expect(line(s, 'Bread')).toMatchObject({
      from: 'KB Bakery',
      productId: breadItem,
      need: 12,
      quantity: 2,
      unit: 'box',
      unitsPerBox: 10,
      unitPrice: 20_000,
      why: 'only',
    });
    expect(s.noSupplier).toEqual([{ productId: own.salt, name: 'Salt', need: 12 }]);
    expect(s.onTheWay).toBe(0);
    expect(s.suppliers.find((g) => g.supplier.manual)?.supplier.name).toBe('KB Bakery');
    // Reading saves nothing.
    const drafts = await store().get('/market/order-drafts').expect(200);
    expect(drafts.body.items).toEqual([]);
  });

  it('takes the supplier it was last ordered from, in whole boxes, over a cheaper one', async () => {
    await asOwner({ organizationId: shopId, userId: shop.userId }, async (tx) => {
      const old = new Date(Date.now() - 20 * 86_400_000);
      await tx.order.create({
        data: {
          organizationId: distId,
          contractorOrgId: shopId,
          deliveryDate: new Date(addDays(today, -19)),
          status: 'placed',
          placedAt: old,
          placedById: shop.userId,
          lines: {
            create: [{ productId: theirs.olives!, productName: 'Olives 170 g', quantity: 12 }],
          },
        },
      });
    });
    // 20 days of sales need 18 pieces: two boxes of 12.
    expect(line(await suggested(20), 'Olives')).toMatchObject({
      from: 'Olive House',
      need: 18,
      quantity: 24,
      step: 12,
      why: 'last',
    });
  });

  it('leaves out what is on the truck or already ordered', async () => {
    await store()
      .put(`/market/order-drafts/${dist2Id}`)
      .send({
        lines: [{ productId: theirs.olives2, quantity: 5, name: 'Ripe olives', unitPrice: 2800 }],
      })
      .expect(200);
    expect(line(await suggested(), 'Olives')).toMatchObject({ need: 7 });
    await store()
      .post(`/market/custom-suppliers/${manualId}/orders`)
      .send({ pickupOn: addDays(today, 1), lines: [{ itemId: breadItem, quantity: 2 }] })
      .expect(201);
    const s = await suggested();
    expect(line(s, 'Bread')).toBeUndefined();
    expect(s.onTheWay).toBe(1);
  });

  it('is for the store’s admins and managers only, and one store never sees another’s', async () => {
    const path = '/market/order-drafts/suggested';
    await api.as(clerk, shopId).get(path).expect(403);
    await api.as(other, shopId).get(path).expect(404);
    await api.as(dist, distId).get(path).expect(403);
    await store().get(`${path}?cover=0`).expect(400);
    const far = await api.as(other, otherId).get(path).expect(200);
    expect(far.body).toEqual({ cover: 14, suppliers: [], noSupplier: [], onTheWay: 0 });
  });
});

describe('the notice when items start to run out', () => {
  const run = (now: Date) => app.get(OrderSuggestionsService).sendLowStock(now);
  const notices = () =>
    asOwner({ organizationId: shopId, userId: shop.userId }, (tx) =>
      tx.notification.findMany({
        where: { organizationId: shopId, type: 'stock.low' },
        orderBy: { createdAt: 'asc' },
      }),
    );

  it('comes by day, names what is new, and is not repeated for the same items', async () => {
    expect(await run(at('03:00'))).toBe(0);
    expect(await run(at('10:00'))).toBe(1);
    expect(await run(at('11:00'))).toBe(0);
    const [n, ...more] = await notices();
    expect(more).toEqual([]);
    expect(n).toMatchObject({ userId: shop.userId, payload: { n: 3 } });
    // The next day the same three items are still low: nothing new to say.
    const tomorrow = new Date(at('10:00').getTime() + 86_400_000);
    expect(await run(tomorrow)).toBe(0);
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: own.cola, quantity: 295 }] })
      .expect(200);
    expect(await run(tomorrow)).toBe(1);
    expect((await notices())[1]?.payload).toMatchObject({ n: 4, items: 'Cola' });
  });
});
