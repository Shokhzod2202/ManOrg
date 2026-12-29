/**
 * Decided 2026-12-13 (owner): a store orders from its own custom suppliers like from a
 * distributor: quantities of the items on that supplier's list, a pickup day, and an invoice.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let worker: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
let supplierId: string;
let riceItem: string;
let oilItem: string;
let teaItem: string;
let orderId: string;
const store = () => api.as(admin, storeId);
const today = () => localDate('Asia/Seoul');
const tomorrow = () => addDays(today(), 1);

async function product(name: string, barcode: string, caseQuantity?: number) {
  const res = await store()
    .post('/market/products')
    .send({ name, barcodes: [{ barcode }], ...(caseQuantity ? { caseQuantity } : {}) })
    .expect(201);
  return res.body.id as string;
}

async function item(productId: string, body: Record<string, unknown> = {}) {
  const res = await store()
    .post(`/market/custom-suppliers/${supplierId}/items`)
    .send({ productId, ...body })
    .expect(201);
  return res.body.id as string;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  worker = await api.hireEmployee(storeId, admin, 'Cashier');
  supplierId = (
    await store().post('/market/custom-suppliers').send({ name: 'KB Halal' }).expect(201)
  ).body.id;
  riceItem = await item(await product('Basmati rice 5 kg', '8801234500017', 4), { price: 52_000 });
  oilItem = await item(await product('Sunflower oil 1 L', '8801234500024'), {
    unit: 'piece',
    price: 4_500,
  });
  teaItem = await item(await product('Black tea 450 g', '8801234500031'));
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('ordering from a custom supplier', () => {
  it('places an order numbered per supplier, with prices as they are now', async () => {
    const res = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({
        pickupOn: tomorrow(),
        note: 'Pick up after 10',
        lines: [
          { itemId: riceItem, quantity: 2 },
          { itemId: oilItem, quantity: 6 },
          { itemId: teaItem, quantity: 1 },
        ],
      })
      .expect(201);
    orderId = res.body.id;
    expect(res.body).toMatchObject({
      supplierId,
      supplierName: 'KB Halal',
      number: 1,
      pickupOn: tomorrow(),
      note: 'Pick up after 10',
      status: 'placed',
      lineCount: 3,
      total: 2 * 52_000 + 6 * 4_500,
      unpricedLines: 1,
      store: { name: 'Halal Mart' },
      version: 1,
    });
    expect(res.body.lines).toEqual([
      expect.objectContaining({
        itemId: riceItem,
        name: 'Basmati rice 5 kg',
        barcode: '8801234500017',
        unit: 'box',
        unitsPerBox: 4,
        quantity: 2,
        pieces: 8,
        price: 52_000,
        amount: 104_000,
      }),
      expect.objectContaining({ itemId: oilItem, unit: 'piece', pieces: 6, amount: 27_000 }),
      expect.objectContaining({ itemId: teaItem, price: null, amount: null }),
    ]);
    const audit = await auditFor(orderId, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['custom_supplier_order.place']);
  });

  it('keeps the invoice when the item’s price changes later', async () => {
    const detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    const rice = detail.body.items.find((i: { id: string }) => i.id === riceItem);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${riceItem}`)
      .set('If-Match', String(rice.version))
      .send({ price: 60_000 })
      .expect(200);
    const order = await store().get(`/market/custom-supplier-orders/${orderId}`).expect(200);
    expect(order.body.lines[0]).toMatchObject({ price: 52_000, amount: 104_000 });
  });

  it('carries the supplier’s own name of an item, and ours only for the store (issue 164)', async () => {
    const url = `/market/custom-suppliers/${supplierId}/items`;
    const own = (body: Record<string, unknown>, version: number) =>
      store().patch(`${url}/${teaItem}`).set('If-Match', String(version)).send(body);
    const named = await own({ supplierName: '  Чай чёрный 450 г ' }, 1).expect(200);
    expect(named.body).toMatchObject({ name: 'Black tea 450 g', supplierName: 'Чай чёрный 450 г' });
    const audit = await auditFor(teaItem, { organizationId: storeId, userId: admin.userId });
    expect(audit.at(-1)).toMatchObject({
      action: 'custom_supplier_item.update',
      before: { supplierName: null },
      after: { supplierName: 'Чай чёрный 450 г' },
    });
    await own({ supplierName: ' ' }, 2).expect(400);
    await own({ supplierName: 'x'.repeat(201) }, 2).expect(400);
    await api
      .as(otherAdmin, otherId)
      .patch(`${url}/${teaItem}`)
      .set('If-Match', '2')
      .send({ supplierName: 'Mine' })
      .expect(404);
    await api
      .as(worker, storeId)
      .patch(`${url}/${teaItem}`)
      .set('If-Match', '2')
      .send({ supplierName: 'Mine' })
      .expect(403);

    // An order already placed keeps the name it went out with.
    const old = await store().get(`/market/custom-supplier-orders/${orderId}`).expect(200);
    expect(old.body.lines[2].name).toBe('Black tea 450 g');
    const other = await store().post('/market/custom-suppliers').send({ name: 'Tea house' });
    const productId = named.body.productId;
    const item = await store()
      .post(`/market/custom-suppliers/${other.body.id}/items`)
      .send({ productId, supplierName: 'Чай чёрный 450 г' })
      .expect(201);
    const order = await store()
      .post(`/market/custom-suppliers/${other.body.id}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: item.body.id, quantity: 1 }] })
      .expect(201);
    expect(order.body.lines[0]).toMatchObject({
      name: 'Чай чёрный 450 г',
      productName: 'Black tea 450 g',
    });
    // The link the supplier opens shows their name, never ours.
    const link = await api.http
      .get(`/api/v1/public/custom-orders/${order.body.sharePath.slice(3)}`)
      .expect(200);
    expect(link.body.lines[0].name).toBe('Чай чёрный 450 г');
    expect(JSON.stringify(link.body)).not.toContain('Black tea');
    // Back to the store's own name.
    const cleared = await own({ supplierName: null }, 2).expect(200);
    expect(cleared.body.supplierName).toBeNull();
  });

  it('sells an item by the box and by the piece, each at its price (issue 163)', async () => {
    const other = await store().post('/market/custom-suppliers').send({ name: 'Drinks house' });
    const base = `/market/custom-suppliers/${other.body.id}`;
    const pear = await product('Pear drink 450 ml', '8801234500048', 12);
    const added = await store()
      .post(`${base}/items`)
      .send({ productId: pear, price: 19_200 })
      .expect(201);
    const itemId = added.body.id as string;
    let version = 1;
    const change = (body: Record<string, unknown>) =>
      store().patch(`${base}/items/${itemId}`).set('If-Match', String(version)).send(body);
    expect(added.body).toMatchObject({
      unit: 'box',
      unitsPerBox: 12,
      piecePrice: null,
      pricePerPiece: 1_600,
      alsoByPiece: false,
    });
    const place = (lines: unknown[]) =>
      store().post(`${base}/orders`).send({ pickupOn: tomorrow(), lines });
    // Sold only by the box: a piece is refused.
    await place([{ itemId, quantity: 5, unit: 'piece' }]).expect(400);
    await place([{ itemId, quantity: 5, unit: 'crate' }]).expect(400);
    await change({ piecePrice: -1 }).expect(400);
    const both = await change({ alsoByPiece: true, piecePrice: 1_700 }).expect(200);
    version = both.body.version;
    expect(both.body).toMatchObject({ price: 19_200, piecePrice: 1_700, pricePerPiece: 1_700 });
    const audit = await auditFor(itemId, { organizationId: storeId, userId: admin.userId });
    expect(audit.at(-1)).toMatchObject({
      before: { piecePrice: null, alsoByPiece: false },
      after: { piecePrice: 1_700, alsoByPiece: true },
    });

    const order = await place([{ itemId, quantity: 5, unit: 'piece' }]).expect(201);
    expect(order.body).toMatchObject({ total: 8_500 });
    expect(order.body.lines[0]).toMatchObject({
      unit: 'piece',
      unitsPerBox: 1,
      pieces: 5,
      price: 1_700,
    });
    // Without a unit a new order counts boxes, and a change keeps what the order counts.
    const boxes = await place([{ itemId, quantity: 2 }]).expect(201);
    expect(boxes.body.lines[0]).toMatchObject({ unit: 'box', pieces: 24, amount: 38_400 });
    const url = `/market/custom-supplier-orders/${order.body.id}`;
    const more = await store()
      .patch(url)
      .set('If-Match', '1')
      .send({ lines: [{ itemId, quantity: 7 }] })
      .expect(200);
    expect(more.body.lines[0]).toMatchObject({ unit: 'piece', quantity: 7, amount: 11_900 });

    // The supplier's price is for a piece: it stays with pieces and goes with a change to boxes.
    const token = order.body.sharePath.slice(3);
    await api.http
      .patch(`/api/v1/public/custom-orders/${token}`)
      .set('If-Match', String(more.body.version))
      .send({ lines: [{ id: more.body.lines[0].id, price: 1_500 }] })
      .expect(200);
    let now = await store().get(url).expect(200);
    now = await store()
      .patch(url)
      .set('If-Match', String(now.body.version))
      .send({ lines: [{ itemId, quantity: 8, unit: 'piece' }] })
      .expect(200);
    expect(now.body.lines[0]).toMatchObject({ supplierPrice: 1_500, amount: 12_000 });

    // No longer sold by the piece: a line already ordered so keeps its unit and price.
    version = (await change({ alsoByPiece: false }).expect(200)).body.version;
    now = await store()
      .patch(url)
      .set('If-Match', String(now.body.version))
      .send({ lines: [{ itemId, quantity: 9, unit: 'piece' }] })
      .expect(200);
    expect(now.body.lines[0]).toMatchObject({ unit: 'piece', unitsPerBox: 1, price: 1_700 });
    now = await store()
      .patch(url)
      .set('If-Match', String(now.body.version))
      .send({ lines: [{ itemId, quantity: 1, unit: 'box' }] })
      .expect(200);
    expect(now.body.lines[0]).toMatchObject({ supplierPrice: null, amount: 19_200 });

    // Sold by the piece only: the saved piece price is its price, and box fields are refused.
    const single = await change({ unit: 'piece' }).expect(200);
    version = single.body.version;
    expect(single.body).toMatchObject({
      unit: 'piece',
      unitsPerBox: 1,
      price: 1_700,
      piecePrice: null,
      pricePerPiece: 1_700,
      alsoByPiece: false,
    });
    await change({ piecePrice: 1_800 }).expect(400);
    await change({ alsoByPiece: true }).expect(400);
  });

  it('numbers the next order 2 and lists the newest first', async () => {
    const next = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(201);
    expect(next.body).toMatchObject({ number: 2, total: 60_000, unpricedLines: 0 });
    const list = await store().get(`/market/custom-suppliers/${supplierId}/orders`).expect(200);
    expect(list.body.items.map((o: { number: number }) => o.number)).toEqual([2, 1]);
  });

  it('refuses a past pickup day, unknown items and the same item twice', async () => {
    const url = `/market/custom-suppliers/${supplierId}/orders`;
    await store()
      .post(url)
      .send({ pickupOn: addDays(today(), -1), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(400);
    await store()
      .post(url)
      .send({ pickupOn: today(), lines: [{ itemId: supplierId, quantity: 1 }] })
      .expect(400);
    await store()
      .post(url)
      .send({
        pickupOn: today(),
        lines: [
          { itemId: riceItem, quantity: 1 },
          { itemId: riceItem, quantity: 2 },
        ],
      })
      .expect(400);
    await store().post(url).send({ pickupOn: today(), lines: [] }).expect(400);
    await store()
      .post(url)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 0 }] })
      .expect(400);
  });

  it('changes a placed order with the version, then cancels it', async () => {
    const url = `/market/custom-supplier-orders/${orderId}`;
    await store().patch(url).send({ note: 'x' }).expect(428);
    const changed = await store()
      .patch(url)
      .set('If-Match', '1')
      .send({ pickupOn: addDays(today(), 2), lines: [{ itemId: teaItem, quantity: 3 }] })
      .expect(200);
    expect(changed.body).toMatchObject({
      pickupOn: addDays(today(), 2),
      lineCount: 1,
      total: 0,
      unpricedLines: 1,
      version: 2,
    });
    await store().patch(url).set('If-Match', '1').send({ note: 'late' }).expect(409);
    const cancelled = await store()
      .patch(url)
      .set('If-Match', '2')
      .send({ cancelled: true })
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    const closed = await store()
      .patch(url)
      .set('If-Match', '3')
      .send({ note: 'again' })
      .expect(409);
    expect(closed.body.error.code).toBe('ORDER_CLOSED');
    const audit = await auditFor(orderId, { organizationId: storeId, userId: admin.userId });
    expect(audit.map((a) => a.action)).toEqual([
      'custom_supplier_order.place',
      'custom_supplier_order.update',
      'custom_supplier_order.cancel',
    ]);
  });

  it('does not order an item taken off the list or from an archived supplier', async () => {
    const detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    const tea = detail.body.items.find((i: { id: string }) => i.id === teaItem);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${teaItem}`)
      .set('If-Match', String(tea.version))
      .send({ archived: true })
      .expect(200);
    await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: teaItem, quantity: 1 }] })
      .expect(400);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', String(detail.body.version))
      .send({ archived: true })
      .expect(200);
    const res = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(409);
    expect(res.body.error.code).toBe('SUPPLIER_ARCHIVED');
  });
});

describe("the supplier's order link (no account)", () => {
  let linkOrder: string;
  let token: string;
  const pub = () => ({
    get: (t: string) => api.http.get(`/api/v1/public/custom-orders/${t}`),
    patch: (t: string) => api.http.patch(`/api/v1/public/custom-orders/${t}`),
  });

  it('gives each new order a link that shows the order without signing in', async () => {
    const detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', String(detail.body.version))
      .send({ archived: false })
      .expect(200);
    const placed = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({
        pickupOn: tomorrow(),
        lines: [
          { itemId: riceItem, quantity: 3 },
          { itemId: oilItem, quantity: 10 },
        ],
      })
      .expect(201);
    linkOrder = placed.body.id;
    expect(placed.body.sharePath).toMatch(/^\/o\/[A-Za-z0-9_-]{38}$/);
    token = placed.body.sharePath.slice(3);

    const res = await pub().get(token).expect(200);
    expect(res.body).toMatchObject({
      store: { name: 'Halal Mart' },
      supplierName: 'KB Halal',
      pickupOn: tomorrow(),
      status: 'placed',
      total: 225_000,
      supplierNote: null,
      supplierUpdatedAt: null,
    });
    expect(res.body.lines).toEqual([
      expect.objectContaining({ name: 'Basmati rice 5 kg', unit: 'box', quantity: 3 }),
      expect.objectContaining({ name: 'Sunflower oil 1 L', unit: 'piece', quantity: 10 }),
    ]);
    // Only what the supplier needs: no ids of the store's items, products or people.
    expect(res.body.lines[0].itemId).toBeUndefined();
    expect(res.body.lines[0].productId).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(admin.userId);
  });

  it('a wrong link answers 404', async () => {
    await pub().get('nope').expect(404);
    // Change the second-to-last character, which is fully significant in base64url, to one it is
    // not. Replacing the last two with a fixed "AA" matched the real token about 1 time in 256.
    const i = token.length - 2;
    const wrong = `${token.slice(0, i)}${token[i] === 'A' ? 'B' : 'A'}${token.slice(i + 1)}`;
    await pub().get(wrong).expect(404);
  });

  it('lets the supplier change quantities, mark out of stock and add prices', async () => {
    const before = await pub().get(token).expect(200);
    const [rice, oil] = before.body.lines;
    await pub().patch(token).send({ note: 'x' }).expect(428);
    const res = await pub()
      .patch(token)
      .set('If-Match', String(before.body.version))
      .send({
        note: 'Only 2 boxes of rice left',
        lines: [
          { id: rice.id, quantity: 2, price: 50_000 },
          { id: oil.id, outOfStock: true },
        ],
      })
      .expect(200);
    expect(res.body).toMatchObject({
      supplierNote: 'Only 2 boxes of rice left',
      total: 100_000,
      unpricedLines: 0,
      version: before.body.version + 1,
    });
    expect(res.body.supplierUpdatedAt).not.toBeNull();
    expect(res.body.lines[0]).toMatchObject({
      quantity: 3,
      supplierQuantity: 2,
      finalQuantity: 2,
      price: 60_000,
      supplierPrice: 50_000,
      unitPrice: 50_000,
      amount: 100_000,
    });
    expect(res.body.lines[1]).toMatchObject({ outOfStock: true, finalQuantity: 0, amount: 0 });

    const invoice = await store().get(`/market/custom-supplier-orders/${linkOrder}`).expect(200);
    expect(invoice.body).toMatchObject({
      total: 100_000,
      supplierNote: 'Only 2 boxes of rice left',
    });
    expect(invoice.body.lines[0]).toMatchObject({
      supplierQuantity: 2,
      pieces: 8,
      amount: 100_000,
    });

    // An old version, or a line from another order, is refused.
    await pub()
      .patch(token)
      .set('If-Match', String(before.body.version))
      .send({ note: 'y' })
      .expect(409);
    await pub()
      .patch(token)
      .set('If-Match', String(res.body.version))
      .send({ lines: [{ id: orderId, quantity: 1 }] })
      .expect(400);
  });

  it('the same quantity as ordered counts as unchanged', async () => {
    const now = await pub().get(token).expect(200);
    const res = await pub()
      .patch(token)
      .set('If-Match', String(now.body.version))
      .send({ lines: [{ id: now.body.lines[0].id, quantity: 3 }] })
      .expect(200);
    expect(res.body.lines[0]).toMatchObject({ supplierQuantity: null, finalQuantity: 3 });
  });

  it('when the store changes its quantities, the supplier’s prices and out of stock stay', async () => {
    const now = await store().get(`/market/custom-supplier-orders/${linkOrder}`).expect(200);
    const res = await store()
      .patch(`/market/custom-supplier-orders/${linkOrder}`)
      .set('If-Match', String(now.body.version))
      .send({
        lines: [
          { itemId: riceItem, quantity: 5 },
          { itemId: oilItem, quantity: 4 },
        ],
      })
      .expect(200);
    expect(res.body.lines[0]).toMatchObject({
      quantity: 5,
      supplierQuantity: null,
      supplierPrice: 50_000,
      amount: 250_000,
    });
    expect(res.body.lines[1]).toMatchObject({ quantity: 4, outOfStock: true, finalQuantity: 0 });
    expect(res.body.total).toBe(250_000);
  });

  it('records the supplier’s changes as made from the link', async () => {
    const audit = await auditFor(linkOrder, { organizationId: storeId, userId: admin.userId });
    const fromLink = audit.filter((a) => a.action === 'custom_supplier_order.supplier_update');
    expect(fromLink).toHaveLength(2);
    expect(fromLink[0]!.actorId).toBe('00000000-0000-4000-8000-000000000000');
    expect(fromLink[0]!.after).toMatchObject({ via: 'order_link' });
  });

  it('a cancelled order shows on its link but can no longer change', async () => {
    const shared = await store()
      .post(`/market/custom-supplier-orders/${orderId}/share`)
      .expect(200);
    const t = shared.body.sharePath.slice(3);
    const res = await pub().get(t).expect(200);
    expect(res.body.status).toBe('cancelled');
    const closed = await pub()
      .patch(t)
      .set('If-Match', String(res.body.version))
      .send({ note: 'late' })
      .expect(409);
    expect(closed.body.error.code).toBe('ORDER_CLOSED');
  });

  it('an order placed before links existed gets one when the store shares it', async () => {
    await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.customSupplierOrder.update({ where: { id: linkOrder }, data: { shareToken: null } }),
    );
    await pub().get(token).expect(404);
    const before = await store().get(`/market/custom-supplier-orders/${linkOrder}`).expect(200);
    expect(before.body.sharePath).toBeNull();
    const shared = await store()
      .post(`/market/custom-supplier-orders/${linkOrder}/share`)
      .expect(200);
    expect(shared.body.sharePath).toMatch(/^\/o\//);
    expect(shared.body.sharePath).not.toBe(`/o/${token}`);
    const again = await store()
      .post(`/market/custom-supplier-orders/${linkOrder}/share`)
      .expect(200);
    expect(again.body.sharePath).toBe(shared.body.sharePath);
    await pub().get(shared.body.sharePath.slice(3)).expect(200);
  });

  it('another store and staff cannot make links', async () => {
    await api
      .as(otherAdmin, otherId)
      .post(`/market/custom-supplier-orders/${linkOrder}/share`)
      .expect(404);
    await api
      .as(worker, storeId)
      .post(`/market/custom-supplier-orders/${linkOrder}/share`)
      .expect(403);
  });
});

describe('taking an order into stock', () => {
  let linkOrder: string;
  const ctx = () => ({ organizationId: storeId, userId: admin.userId });
  const moves = (refId: string) =>
    asOwner(ctx(), (tx) =>
      tx.stockMovement.findMany({
        where: { organizationId: storeId, refType: 'custom_supplier_order', refId },
        include: { lot: { select: { expiresOn: true, lotCode: true } } },
      }),
    );
  const receive = (id: string, version: number, body: Record<string, unknown> = {}) =>
    store()
      .post(`/market/custom-supplier-orders/${id}/receive`)
      .set('If-Match', String(version))
      .send(body);

  it('staff, another store and a missing version are refused', async () => {
    const list = await store().get(`/market/custom-suppliers/${supplierId}/orders`).expect(200);
    linkOrder = list.body.items.find((o: { status: string }) => o.status === 'placed').id;
    const now = await store().get(`/market/custom-supplier-orders/${linkOrder}`).expect(200);
    await api
      .as(worker, storeId)
      .post(`/market/custom-supplier-orders/${linkOrder}/receive`)
      .set('If-Match', String(now.body.version))
      .send({})
      .expect(403);
    await api
      .as(otherAdmin, otherId)
      .post(`/market/custom-supplier-orders/${linkOrder}/receive`)
      .set('If-Match', String(now.body.version))
      .send({})
      .expect(404);
    await store().post(`/market/custom-supplier-orders/${linkOrder}/receive`).send({}).expect(428);
  });

  it('takes what is coming into stock in pieces, at the supplier’s price per piece', async () => {
    // Decided 2026-12-13 (owner, #53): the supplier's Auto Stock In switch is stored only; its
    // orders are still taken in by hand.
    const sup = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}`)
      .set('If-Match', String(sup.body.version))
      .send({ autoStockIn: true })
      .expect(200);
    expect(await moves(linkOrder)).toHaveLength(0);
    const now = await store().get(`/market/custom-supplier-orders/${linkOrder}`).expect(200);
    // Rice: 5 boxes of 4 at the supplier's 50,000 a box. Oil: out of stock.
    expect(now.body.lines[0]).toMatchObject({ finalQuantity: 5, pieces: 20, unitPrice: 50_000 });
    expect(now.body.lines[1]).toMatchObject({ outOfStock: true, pieces: 0 });
    const res = await receive(linkOrder, now.body.version).expect(200);
    expect(res.body).toMatchObject({ status: 'received', version: now.body.version + 1 });
    expect(res.body.receivedAt).not.toBeNull();
    expect(res.body.lines[0].receivedPieces).toBe(20);
    expect(res.body.lines[1].receivedPieces).toBe(0);
    const rows = await moves(linkOrder);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      productId: now.body.lines[0].productId,
      kind: 'receive',
      quantity: 20,
      unitCost: 12_500,
      actorId: admin.userId,
    });
  });

  it('is taken in once, and a received order no longer changes', async () => {
    const now = await store().get(`/market/custom-supplier-orders/${linkOrder}`).expect(200);
    const again = await receive(linkOrder, now.body.version).expect(409);
    expect(again.body.error.code).toBe('ALREADY_RECEIVED');
    const change = await store()
      .patch(`/market/custom-supplier-orders/${linkOrder}`)
      .set('If-Match', String(now.body.version))
      .send({ note: 'late' })
      .expect(409);
    expect(change.body.error.code).toBe('ORDER_CLOSED');
    const link = await api.http
      .patch(`/api/v1/public/custom-orders/${now.body.sharePath.slice(3)}`)
      .set('If-Match', String(now.body.version))
      .send({ note: 'late' })
      .expect(409);
    expect(link.body.error.code).toBe('ORDER_CLOSED');
    expect(await moves(linkOrder)).toHaveLength(1);
    const audit = await auditFor(linkOrder, ctx());
    const received = audit.filter((a) => a.action === 'custom_supplier_order.receive');
    expect(received).toHaveLength(1);
    expect(received[0]!.after).toMatchObject({
      status: 'received',
      lines: [
        expect.objectContaining({ name: 'Basmati rice 5 kg', pieces: 20, unitCost: 12_500 }),
        expect.objectContaining({ name: 'Sunflower oil 1 L', pieces: 0 }),
      ],
    });
  });

  it('takes in how many came, with an expiry date; unpriced lines have no cost', async () => {
    // Tea was taken off the list in an earlier test; put it back.
    const detail = await store().get(`/market/custom-suppliers/${supplierId}`).expect(200);
    const teaRow = detail.body.items.find((i: { id: string }) => i.id === teaItem);
    await store()
      .patch(`/market/custom-suppliers/${supplierId}/items/${teaItem}`)
      .set('If-Match', String(teaRow.version))
      .send({ archived: false })
      .expect(200);
    const placed = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({
        pickupOn: tomorrow(),
        lines: [
          { itemId: oilItem, quantity: 6 },
          { itemId: teaItem, quantity: 2 },
        ],
      })
      .expect(201);
    const [oil, tea] = placed.body.lines;
    await receive(placed.body.id, placed.body.version, {
      lines: [{ id: orderId, pieces: 1 }],
    }).expect(400);
    await receive(placed.body.id, placed.body.version, {
      lines: [
        { id: oil.id, pieces: 0 },
        { id: tea.id, pieces: 0 },
      ],
    }).expect(400);
    const res = await receive(placed.body.id, placed.body.version, {
      lines: [{ id: oil.id, pieces: 5, expiresOn: '2027-06-30', lotCode: 'B12' }],
    }).expect(200);
    expect(res.body.lines.map((l: { receivedPieces: number }) => l.receivedPieces)).toEqual([
      5,
      tea.pieces,
    ]);
    const rows = await moves(placed.body.id);
    expect(rows).toHaveLength(2);
    const oilIn = rows.find((r) => r.productId === oil.productId);
    const teaIn = rows.find((r) => r.productId === tea.productId);
    expect(oilIn).toMatchObject({ quantity: 5, unitCost: 4_500 });
    expect(oilIn!.lot?.expiresOn?.toISOString().slice(0, 10)).toBe('2027-06-30');
    expect(oilIn!.lot?.lotCode).toBe('B12');
    expect(teaIn).toMatchObject({ quantity: tea.pieces, unitCost: null });
  });

  it('a cancelled order cannot be taken in', async () => {
    const cancelled = await store().get(`/market/custom-supplier-orders/${orderId}`).expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    const res = await receive(orderId, cancelled.body.version).expect(409);
    expect(res.body.error.code).toBe('ORDER_CLOSED');
  });
});

/** Decided 2026-12-14 (owner): the store corrects a Manual supplier's invoice itself. */
describe("correcting a Manual supplier's invoice", () => {
  let id: string;
  let rice: string;
  let oil: string;
  let ricePrice: number;
  const ctx = () => ({ organizationId: storeId, userId: admin.userId });
  const correct = (orderId: string, version: number | null, body: Record<string, unknown>) => {
    const req = store().patch(`/market/custom-supplier-orders/${orderId}/invoice`);
    return (version === null ? req : req.set('If-Match', String(version))).send(body);
  };

  beforeAll(async () => {
    const placed = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({
        pickupOn: tomorrow(),
        lines: [
          { itemId: riceItem, quantity: 2 },
          { itemId: oilItem, quantity: 6 },
        ],
      })
      .expect(201);
    id = placed.body.id;
    [rice, oil] = placed.body.lines.map((l: { id: string }) => l.id);
    ricePrice = placed.body.lines[0].price;
  });

  it('staff, another store, a missing or old version and bad lines are refused', async () => {
    const body = { lines: [{ id: rice, quantity: 1 }] };
    await api
      .as(worker, storeId)
      .patch(`/market/custom-supplier-orders/${id}/invoice`)
      .set('If-Match', '1')
      .send(body)
      .expect(403);
    await api
      .as(otherAdmin, otherId)
      .patch(`/market/custom-supplier-orders/${id}/invoice`)
      .set('If-Match', '1')
      .send(body)
      .expect(404);
    await correct(id, null, body).expect(428);
    await correct(id, 1, { lines: [] }).expect(400);
    await correct(id, 1, { lines: [{ id: rice, quantity: -1 }] }).expect(400);
    await correct(id, 1, {
      lines: [
        { id: rice, quantity: 1 },
        { id: rice, price: 1 },
      ],
    }).expect(400);
    const unknown = await correct(id, 1, { lines: [{ id: orderId, quantity: 1 }] }).expect(400);
    expect(unknown.body.error.code).toBe('VALIDATION_FAILED');
    await correct(id, 9, body).expect(409);
  });

  it('changes quantities, prices and out of stock on the invoice without asking anyone', async () => {
    const res = await correct(id, 1, {
      lines: [
        { id: rice, quantity: 3, price: 50_000 },
        { id: oil, outOfStock: true },
      ],
    }).expect(200);
    expect(res.body).toMatchObject({
      status: 'placed',
      total: 150_000,
      version: 2,
      supplierUpdatedAt: null,
    });
    expect(res.body.lines[0]).toMatchObject({
      quantity: 2,
      supplierQuantity: 3,
      finalQuantity: 3,
      supplierPrice: 50_000,
      unitPrice: 50_000,
      amount: 150_000,
    });
    expect(res.body.lines[1]).toMatchObject({ outOfStock: true, finalQuantity: 0, amount: 0 });
  });

  it('the ordered quantity and the store’s own price undo a correction', async () => {
    const res = await correct(id, 2, {
      lines: [
        { id: rice, quantity: 2, price: ricePrice },
        { id: oil, outOfStock: false, price: null },
      ],
    }).expect(200);
    expect(res.body.lines[0]).toMatchObject({ supplierQuantity: null, supplierPrice: null });
    expect(res.body.lines[1]).toMatchObject({ outOfStock: false, supplierPrice: null });
    expect(res.body.total).toBe(2 * ricePrice + 6 * 4_500);
    const audit = await auditFor(id, ctx());
    const corrections = audit.filter((a) => a.action === 'custom_supplier_order.correct');
    expect(corrections).toHaveLength(2);
    expect(corrections[0]).toMatchObject({ actorId: admin.userId });
  });

  it('corrects an order already taken into stock, and the stock stays as it came in', async () => {
    const moves = () =>
      asOwner(ctx(), (tx) =>
        tx.stockMovement.findMany({
          where: { organizationId: storeId, refType: 'custom_supplier_order', refId: id },
        }),
      );
    const now = await store().get(`/market/custom-supplier-orders/${id}`).expect(200);
    const productId = now.body.lines[0].productId as string;
    await store().put(`/market/products/${productId}/selling`).send({ selling: false }).expect(200);
    await store()
      .post(`/market/custom-supplier-orders/${id}/receive`)
      .set('If-Match', String(now.body.version))
      .send({})
      .expect(200);
    // Decided 2026-12-29 (owner): taken into stock, so it is sold again.
    const stock = await store().get('/market/stock').expect(200);
    expect(
      stock.body.items.find((i: { productId: string }) => i.productId === productId),
    ).toMatchObject({ sellingStopped: false });
    const before = await moves();
    const res = await correct(id, now.body.version + 1, {
      lines: [{ id: oil, quantity: 5 }],
    }).expect(200);
    expect(res.body).toMatchObject({ status: 'received', total: 2 * ricePrice + 5 * 4_500 });
    expect(res.body.lines[1].receivedPieces).toBe(6);
    expect(await moves()).toEqual(before);
  });

  it('a cancelled order cannot be corrected', async () => {
    const cancelled = await store().get(`/market/custom-supplier-orders/${orderId}`).expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    const res = await correct(orderId, cancelled.body.version, {
      lines: [{ id: cancelled.body.lines[0].id, quantity: 1 }],
    }).expect(409);
    expect(res.body.error.code).toBe('ORDER_CLOSED');
  });
});

describe('custom supplier orders stay private', () => {
  it('another store cannot see or change them', async () => {
    const other = api.as(otherAdmin, otherId);
    await other.get(`/market/custom-suppliers/${supplierId}/orders`).expect(404);
    await other.get(`/market/custom-supplier-orders/${orderId}`).expect(404);
    await other
      .patch(`/market/custom-supplier-orders/${orderId}`)
      .set('If-Match', '1')
      .send({ note: 'mine' })
      .expect(404);
    await other
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: today(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(404);
  });

  it('staff are refused', async () => {
    await api.as(worker, storeId).get(`/market/custom-supplier-orders/${orderId}`).expect(403);
    await api.as(worker, storeId).get(`/market/custom-suppliers/${supplierId}/orders`).expect(403);
  });
});
