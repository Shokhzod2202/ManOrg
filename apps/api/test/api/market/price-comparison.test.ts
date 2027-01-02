/**
 * Decided 2027-01-01 (owner): a store compares its own suppliers' prices for the same product. It
 * sees only prices it could already see, and no supplier sees another's.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

const OLIVES = '053800325002';
const DATES = '8801234567893';
const PATH = '/market/price-comparison';

let app: INestApplication;
let api: Api;
let shop: Session;
let other: Session;
let cashier: Session;
let shopId: string;
let otherId: string;
let ownProduct: string;
let manualId: string;
const dists: { s: Session; id: string; olives: string }[] = [];
const store = () => api.as(shop, shopId);
const product = async (s: Session, orgId: string, body: object) =>
  (
    await api
      .as(s, orgId)
      .post('/market/products')
      .send({ halalStatus: 'halal', ...body })
      .expect(201)
  ).body.id as string;

interface Row {
  productId: string | null;
  name: string;
  payMore: number;
  offers: {
    supplier: { id: string; name: string; manual: boolean };
    pricePerPiece: number;
    lastOrderedAt: string | null;
  }[];
}
const compare = async (query = '') =>
  (await store().get(`${PATH}${query}`).expect(200)).body as { total: number; items: Row[] };
const prices = (r?: Row) => r?.offers.map((o) => [o.supplier.name, o.pricePerPiece]);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  shop = await api.register('Shop Owner');
  other = await api.register('Other Shop');
  shopId = await api.createOrganization(shop, 'Corner Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Far Mart', 'contractor');
  cashier = await api.hireEmployee(shopId, shop, 'Cashier');
  ownProduct = await product(shop, shopId, {
    name: 'Lindsay Olives',
    barcodes: [{ barcode: OLIVES }],
  });
  // The third one is asked but never approved this store.
  for (const [name, price, approve] of [
    ['Olive House', 3000, true],
    ['Food Link', 2800, true],
    ['Not Approved', 10, false],
  ] as const) {
    const s = await api.register(`${name} Admin`);
    const id = await api.createOrganization(s, name, 'distributor');
    const applied = await store().post(`/organizations/${id}/applications`).expect(201);
    if (approve) await api.as(s, id).post(`/applications/${applied.body.id}/approve`).expect(200);
    const olives = await product(s, id, {
      name: `${name} olives`,
      anchorPrice: price,
      barcodes: [{ barcode: OLIVES }],
    });
    dists.push({ s, id, olives });
  }
  manualId = (
    await store().post('/market/custom-suppliers').send({ name: 'Ansan Market' }).expect(201)
  ).body.id as string;
  // A box of 10 for 26,000 is 2,600 a piece. Nothing here is a product of the store.
  await store()
    .post(`/market/custom-suppliers/${manualId}/items`)
    .send({
      supplierName: 'Dates 1 kg',
      barcodes: [{ barcode: DATES }],
      unit: 'box',
      unitsPerBox: 10,
      price: 26000,
    })
    .expect(201);
  await product(dists[0]!.s, dists[0]!.id, {
    name: 'Medjool dates',
    anchorPrice: 2900,
    barcodes: [{ barcode: DATES }],
  });
  // Hidden from every store.
  await product(dists[1]!.s, dists[1]!.id, {
    name: 'Secret dates',
    anchorPrice: 100,
    hidden: true,
    barcodes: [{ barcode: DATES }],
  });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe("a store compares its own suppliers' prices", () => {
  it('lists what two suppliers sell, connected or Manual, cheapest per piece first', async () => {
    const r = await compare();
    expect(r.total).toBe(2);
    const olives = r.items.find((i) => i.productId === ownProduct);
    expect(olives?.name).toBe('Lindsay Olives');
    expect(prices(olives)).toEqual([
      ['Food Link', 2800],
      ['Olive House', 3000],
    ]);
    const dates = r.items.find((i) => i.productId === null);
    expect(prices(dates)).toEqual([
      ['Ansan Market', 2600],
      ['Olive House', 2900],
    ]);
  });

  it('keeps one supplier, and a limit still says how many there are', async () => {
    const one = await compare(`?supplierId=${dists[1]!.id}`);
    expect(one.items.map((i) => i.productId)).toEqual([ownProduct]);
    const manual = await compare(`?supplierId=${manualId}`);
    expect(manual.items.map((i) => i.productId)).toEqual([null]);
    const cut = await compare('?limit=1');
    expect([cut.total, cut.items.length]).toEqual([2, 1]);
  });

  it('says what the store pays too much where it ordered last', async () => {
    await store()
      .post('/orders')
      .send({
        providerId: dists[0]!.id,
        deliveryDate: '2030-01-10',
        lines: [{ productId: dists[0]!.olives, quantity: 6 }],
      })
      .expect(201);
    const r = await compare();
    expect(r.items[0]).toMatchObject({ productId: ownProduct, payMore: 200 });
    expect(r.items[0]!.offers.map((o) => o.lastOrderedAt !== null)).toEqual([false, true]);
  });

  it("uses this store's own price: its tier, a tier's fixed price, and a sale", async () => {
    const { s, id, olives } = dists[0]!;
    const shown = async () => {
      const at = (await compare()).items.find((i) => i.productId === ownProduct)!.offers;
      const mine = at.find((o) => o.supplier.id === id)!.pricePerPiece;
      const catalog = await store().get(`/market/suppliers/${id}/catalog`).expect(200);
      const same = catalog.body.items.find((i: { id: string }) => i.id === olives).yourPrice;
      expect(mine).toBe(same);
      return mine;
    };
    const tier = await asOwner({ organizationId: id, userId: s.userId }, async (tx) => {
      const t = await tx.priceTier.create({
        data: { organizationId: id, name: 'Regular', discountPercent: 10 },
      });
      await tx.contractorLink.updateMany({
        where: { organizationId: id, contractorOrgId: shopId },
        data: { priceTierId: t.id },
      });
      return t;
    });
    expect(await shown()).toBe(2700);
    await api
      .as(s, id)
      .put(`/market/products/${olives}/tier-prices/${tier.id}`)
      .send({ unitPrice: 2650 })
      .expect(200);
    expect(await shown()).toBe(2650);
    await asOwner({ organizationId: id, userId: s.userId }, (tx) =>
      tx.productSale.create({
        data: {
          organizationId: id,
          productId: olives,
          salePrice: 2000,
          startsAt: new Date(Date.now() - 1000),
          createdById: s.userId,
        },
      }),
    );
    expect(await shown()).toBe(2000);
  });
});

describe('who may compare', () => {
  it('is for people who order in a store, never for a supplier', async () => {
    await api.http.get(`/api/v1${PATH}`).expect(401);
    await api.as(cashier, shopId).get(PATH).expect(403);
    await api.as(dists[0]!.s, dists[0]!.id).get(PATH).expect(403);
    await api.as(other, shopId).get(PATH).expect(404);
  });

  it('shows another store nothing of these suppliers', async () => {
    const r = await api.as(other, otherId).get(PATH).expect(200);
    expect(r.body).toEqual({ total: 0, items: [] });
    const asked = await api.as(other, otherId).get(`${PATH}?supplierId=${manualId}`).expect(200);
    expect(asked.body.items).toEqual([]);
  });

  it('checks what is asked', async () => {
    await store().get(`${PATH}?supplierId=x`).expect(400);
    await store().get(`${PATH}?limit=0`).expect(400);
    await store().get(`${PATH}?price=1`).expect(400);
  });
});
