/**
 * Decided 2026-12-17 (owner): ordering from the Scan screen. For one store item, every approved
 * supplier selling it (shared barcode in any GTIN form, or a match chosen by hand) with the store's
 * price, what is on the caller's truck, and placed orders that can still take a change.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let dist: Session;
let dist2: Session;
let dist3: Session;
let shop: Session;
let other: Session;
let distId: string;
let dist2Id: string;
let dist3Id: string;
let shopId: string;
let otherId: string;
let olives: string;
let distOlives: string;
let dist2Olives: string;
let dist3Olives: string;
const store = () => api.as(shop, shopId);

const product = async (s: Session, orgId: string, body: object) =>
  (await api.as(s, orgId).post('/market/products').send(body).expect(201)).body.id as string;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  dist = await api.register('Dist One');
  dist2 = await api.register('Dist Two');
  dist3 = await api.register('Dist Three');
  shop = await api.register('Shop Owner');
  other = await api.register('Other Shop');
  distId = await api.createOrganization(dist, 'Olive House', 'distributor');
  dist2Id = await api.createOrganization(dist2, 'Food Link', 'distributor');
  dist3Id = await api.createOrganization(dist3, 'Hand Picked', 'distributor');
  shopId = await api.createOrganization(shop, 'Corner Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Far Mart', 'contractor');
  for (const [s, id] of [
    [dist, distId],
    [dist2, dist2Id],
    [dist3, dist3Id],
  ] as const) {
    const applied = await store().post(`/organizations/${id}/applications`).expect(201);
    await api.as(s, id).post(`/applications/${applied.body.id}/approve`).expect(200);
  }
  // The store saved the UPC-A form; one supplier the EAN-13 form, another the same UPC.
  olives = await product(shop, shopId, {
    name: 'LindSay Olives',
    halalStatus: 'halal',
    barcodes: [{ barcode: '053800325002' }],
  });
  distOlives = await product(dist, distId, {
    name: 'Olives (Lindsay)',
    halalStatus: 'halal',
    anchorPrice: 3000,
    barcodes: [{ barcode: '0053800325002' }],
  });
  dist2Olives = await product(dist2, dist2Id, {
    name: 'Lindsay ripe olives',
    halalStatus: 'halal',
    anchorPrice: 2800,
    barcodes: [{ barcode: '053800325002' }],
  });
  // No barcode: linked only because the store matched it by hand.
  dist3Olives = await product(dist3, dist3Id, {
    name: 'Black olives',
    halalStatus: 'halal',
    anchorPrice: 3500,
  });
  await product(dist, distId, { name: 'Hidden olives', halalStatus: 'halal', hidden: true });
  await asOwner({ organizationId: shopId, userId: shop.userId }, (tx) =>
    tx.supplierProductMap.create({
      data: {
        organizationId: shopId,
        supplierOrgId: dist3Id,
        supplierProductId: dist3Olives,
        productId: olives,
      },
    }),
  );
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('who sells this item (Scan → Order)', () => {
  it('lists every supplier selling it with the store price, cheapest first', async () => {
    const r = await store().get(`/market/products/${olives}/offers`).expect(200);
    expect(r.body.product).toEqual({ id: olives, name: 'LindSay Olives' });
    expect(
      r.body.items.map((i: { supplier: { name: string }; product: { id: string } }) => [
        i.supplier.name,
        i.product.id,
      ]),
    ).toEqual([
      ['Food Link', dist2Olives],
      ['Olive House', distOlives],
      ['Hand Picked', dist3Olives],
    ]);
    expect(r.body.items[0]).toMatchObject({
      yourPrice: 2800,
      regularPrice: 2800,
      sale: null,
      onTruck: 0,
      openOrders: [],
      product: { name: 'Lindsay ripe olives', sellUnit: 'box', available: true },
    });
  });

  it('shows what is on the truck and the placed orders that can still change', async () => {
    await store()
      .put(`/market/order-drafts/${distId}`)
      .send({ lines: [{ productId: distOlives, quantity: 4, name: 'Olives', unitPrice: 3000 }] })
      .expect(200);
    const placed = await store()
      .post('/orders')
      .send({
        providerId: dist2Id,
        deliveryDate: '2030-01-10',
        lines: [{ productId: dist2Olives, quantity: 6 }],
      })
      .expect(201);
    const r = await store().get(`/market/products/${olives}/offers`).expect(200);
    const by = (name: string) =>
      r.body.items.find((i: { supplier: { name: string } }) => i.supplier.name === name);
    expect(by('Olive House')).toMatchObject({ onTruck: 4, openOrders: [] });
    expect(by('Food Link').openOrders).toEqual([
      expect.objectContaining({
        id: placed.body.id,
        deliveryDate: '2030-01-10',
        quantity: 6,
        lines: [{ productId: dist2Olives, quantity: 6 }],
      }),
    ]);
  });

  it('a product matched by hand to another item is not offered for this one', async () => {
    const pickled = await product(shop, shopId, {
      name: 'Pickled olives',
      halalStatus: 'halal',
    });
    await asOwner({ organizationId: shopId, userId: shop.userId }, (tx) =>
      tx.supplierProductMap.update({
        where: {
          organizationId_supplierProductId: {
            organizationId: shopId,
            supplierProductId: dist3Olives,
          },
        },
        data: { productId: pickled },
      }),
    );
    const r = await store().get(`/market/products/${olives}/offers`).expect(200);
    expect(r.body.items.map((i: { supplier: { name: string } }) => i.supplier.name)).not.toContain(
      'Hand Picked',
    );
    const p = await store().get(`/market/products/${pickled}/offers`).expect(200);
    expect(p.body.items.map((i: { product: { id: string } }) => i.product.id)).toEqual([
      dist3Olives,
    ]);
  });

  it('an item no supplier sells has an empty list', async () => {
    const own = await product(shop, shopId, {
      name: 'House bread',
      halalStatus: 'halal',
      barcodes: [{ barcode: '0007' }],
    });
    const r = await store().get(`/market/products/${own}/offers`).expect(200);
    expect(r.body.items).toEqual([]);
  });

  it('checks permission, organization and the id', async () => {
    // A seller does not place orders.
    await api.as(dist, distId).get(`/market/products/${distOlives}/offers`).expect(403);
    // Another store cannot read this store's item.
    await api.as(other, otherId).get(`/market/products/${olives}/offers`).expect(404);
    await store().get('/market/products/not-a-uuid/offers').expect(400);
    await api.http.get(`/api/v1/market/products/${olives}/offers`).expect(401);
  });
});
