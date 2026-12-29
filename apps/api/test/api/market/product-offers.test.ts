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

  // Decided 2026-12-27 (owner): a Manual supplier with the item on its list was missing here.
  describe('Manual suppliers', () => {
    let sausage: string;
    let kb: string;
    let kbItem: string;
    let boxed: string;
    let boxedItem: string;
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const manual = async () =>
      (await store().get(`/market/products/${sausage}/offers`).expect(200)).body.manual;
    const supplier = async (s: Session, orgId: string, name: string) =>
      (await api.as(s, orgId).post('/market/custom-suppliers').send({ name }).expect(201)).body
        .id as string;
    const listItem = async (s: Session, orgId: string, id: string, body: object) =>
      (await api.as(s, orgId).post(`/market/custom-suppliers/${id}/items`).send(body).expect(201))
        .body as { id: string; version: number };

    beforeAll(async () => {
      sausage = await product(shop, shopId, {
        name: 'Doktorskaya 600 g',
        halalStatus: 'halal',
        barcodes: [{ barcode: '8809694500016' }],
      });
      kb = await supplier(shop, shopId, 'KB Halal');
      kbItem = (await listItem(shop, shopId, kb, { productId: sausage, unit: 'piece' })).id;
      boxed = await supplier(shop, shopId, 'Box House');
      boxedItem = (
        await listItem(shop, shopId, boxed, {
          productId: sausage,
          unit: 'box',
          unitsPerBox: 10,
          price: 50_000,
        })
      ).id;
      // Another store's public Manual supplier with the same barcode is not this store's.
      const theirs = await supplier(other, otherId, 'Far Supplier');
      const theirItem = await product(other, otherId, {
        name: 'Doktorskaya',
        halalStatus: 'halal',
        barcodes: [{ barcode: '8809694500016' }],
      });
      await listItem(other, otherId, theirs, { productId: theirItem, unit: 'piece' });
      await asOwner({ organizationId: otherId, userId: other.userId }, (tx) =>
        tx.customSupplier.update({ where: { id: theirs }, data: { isPublic: true } }),
      );
    });

    it("lists them with the unit and price, unpriced last, and nobody else's", async () => {
      expect(await manual()).toEqual([
        {
          supplier: { id: boxed, name: 'Box House', logoUrl: null },
          itemId: boxedItem,
          unit: 'box',
          unitsPerBox: 10,
          price: 50_000,
          pricePerPiece: 5_000,
          alsoByPiece: false,
          onTruck: 0,
          onTruckUnit: 'box',
          openOrders: [],
        },
        {
          supplier: { id: kb, name: 'KB Halal', logoUrl: null },
          itemId: kbItem,
          unit: 'piece',
          unitsPerBox: 1,
          price: null,
          pricePerPiece: null,
          alsoByPiece: false,
          onTruck: 0,
          onTruckUnit: 'piece',
          openOrders: [],
        },
      ]);
    });

    it('its order waits on the truck like any other', async () => {
      const saved = await store()
        .put(`/market/order-drafts/${kb}`)
        .send({ lines: [{ productId: kbItem, quantity: 5, name: 'Doktorskaya', unitPrice: null }] })
        .expect(200);
      expect(saved.body.draft.supplier).toEqual({ id: kb, name: 'KB Halal', manual: true });
      const truck = await store().get('/market/order-drafts').expect(200);
      expect(truck.body.items.map((d: { supplier: object }) => d.supplier)).toContainEqual({
        id: kb,
        name: 'KB Halal',
        manual: true,
      });
      expect((await manual())[1]).toMatchObject({ itemId: kbItem, onTruck: 5 });
      // Decided 2026-12-29 (issue 163): a line says whether it counts boxes or pieces, never both.
      const line = { productId: kbItem, quantity: 1, name: 'Doktorskaya', unitPrice: null };
      await store()
        .put(`/market/order-drafts/${kb}`)
        .send({
          lines: [
            { ...line, unit: 'box' },
            { ...line, unit: 'piece' },
          ],
        })
        .expect(400);
      // Another store cannot save an order for it.
      await api
        .as(other, otherId)
        .put(`/market/order-drafts/${kb}`)
        .send({ lines: [{ productId: kbItem, quantity: 1, name: 'x', unitPrice: null }] })
        .expect(404);
    });

    it('shows placed orders, and what it returns can be sent back with the item added', async () => {
      const tea = await product(shop, shopId, { name: 'Tea', halalStatus: 'halal' });
      const teaItem = await listItem(shop, shopId, kb, { productId: tea, unit: 'piece' });
      const placed = (
        await store()
          .post(`/market/custom-suppliers/${kb}/orders`)
          .send({ pickupOn: day(3), lines: [{ itemId: teaItem.id, quantity: 8 }] })
          .expect(201)
      ).body;
      // The supplier has only 6: that stands when an item is added.
      await api.http
        .patch(`/api/v1/public/custom-orders/${placed.sharePath.replace('/o/', '')}`)
        .set('If-Match', String(placed.version))
        .send({ lines: [{ id: placed.lines[0].id, quantity: 6 }] })
        .expect(200);
      const [open] = (await manual())[1].openOrders;
      expect(open).toMatchObject({
        id: placed.id,
        number: 1,
        pickupOn: day(3),
        quantity: 0,
        unit: 'piece',
        lines: [{ itemId: teaItem.id, quantity: 6, unit: 'piece' }],
      });
      await store()
        .patch(`/market/custom-supplier-orders/${open.id}`)
        .set('If-Match', String(open.version))
        .send({ lines: [...open.lines, { itemId: kbItem, quantity: 4 }] })
        .expect(200);
      expect((await manual())[1].openOrders[0]).toMatchObject({ quantity: 4 });

      // An item taken off the list: the order can no longer be changed in one tap.
      await store()
        .patch(`/market/custom-suppliers/${kb}/items/${teaItem.id}`)
        .set('If-Match', String(teaItem.version))
        .send({ archived: true })
        .expect(200);
      expect((await manual())[1].openOrders).toEqual([]);
    });

    it('an archived supplier leaves the list and the truck', async () => {
      const s = (await store().get(`/market/custom-suppliers/${kb}`).expect(200)).body;
      await store()
        .patch(`/market/custom-suppliers/${kb}`)
        .set('If-Match', String(s.version))
        .send({ archived: true })
        .expect(200);
      expect((await manual()).map((o: { itemId: string }) => o.itemId)).toEqual([boxedItem]);
      const truck = await store().get('/market/order-drafts').expect(200);
      expect(
        truck.body.items.map((d: { supplier: { id: string } }) => d.supplier.id),
      ).not.toContain(kb);
      await store().put(`/market/order-drafts/${kb}`).send({ lines: [] }).expect(404);
    });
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
