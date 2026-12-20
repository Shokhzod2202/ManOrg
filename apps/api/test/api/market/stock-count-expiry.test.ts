/**
 * Decided 2026-12-20 (owner): a count with an expiry date is the whole shelf, all with that date
 * (other lots go to 0). Leaving expiry out sets the location's whole on-hand and keeps the dates
 * (soonest expiry first; surplus on the no-expiry lot), decided 2026-12-15. A logged count still
 * clears needsCount.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let clerk: Session;
let storeId: string;

const store = () => api.as(admin, storeId);

interface Lot {
  quantity: number;
  expiresOn: string | null;
}
interface Row {
  onHand: number;
  needsCount: boolean;
  lots: Lot[];
}

const row = async (productId: string): Promise<Row> => {
  const found = (await store().get('/market/stock').expect(200)).body.items.find(
    (i: { productId: string }) => i.productId === productId,
  );
  return found as Row;
};

const qty = (lots: Lot[], expiresOn: string | null) =>
  lots.find((l) => l.expiresOn === expiresOn)?.quantity ?? 0;

async function product(name: string) {
  return (await store().post('/market/products').send({ name, anchorPrice: 1000 }).expect(201)).body
    .id as string;
}

async function receive(productId: string, quantity: number, expiresOn?: string) {
  await store()
    .post('/market/stock/receive')
    .send({
      lines: [{ productId, quantity, ...(expiresOn ? { expiresOn } : {}) }],
    })
    .expect(200);
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Count Admin');
  storeId = await api.createOrganization(admin, 'Count Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Counter');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('a count with an expiry is the whole shelf (decided 2026-12-20)', () => {
  it('11 counted with a date is 11 on hand, even when an undated lot went negative', async () => {
    const id = await product('Omega');
    await receive(id, 4, '2027-03-01');
    await receive(id, 1);
    // Before 2026-12-15 a short sale could leave a lot below zero; old data still has them.
    const plain = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findFirstOrThrow({ where: { productId: id, expiresOn: null } }),
    );
    await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.update({ where: { id: plain.id }, data: { quantity: -8 } }),
    );
    expect((await row(id)).onHand).toBe(-4);

    const counted = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 11, expiresOn: '2027-06-01' }] })
      .expect(200);
    expect(counted.body.status).toBe('approved');
    expect(counted.body.changed).toEqual([
      { productId: id, before: -4, counted: 11, expiresOn: '2027-06-01' },
    ]);
    const after = await row(id);
    expect(after.onHand).toBe(11);
    expect(after.needsCount).toBe(false);
    expect(after.lots).toEqual([
      expect.objectContaining({ expiresOn: '2027-06-01', quantity: 11 }),
    ]);
    const lots = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findMany({ where: { productId: id } }),
    );
    expect(lots.every((l) => l.quantity >= 0)).toBe(true);
  });

  it('moves every other batch to 0 and keeps the movements, with no shortfall recorded', async () => {
    const id = await product('Dated yogurt');
    await receive(id, 4, '2027-03-01');
    await receive(id, 6, '2027-09-01');
    await receive(id, 2);
    const before = await store().get(`/market/stock/movements?product_id=${id}`).expect(200);

    const counted = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 5, expiresOn: '2027-03-01' }] })
      .expect(200);
    const after = await row(id);
    expect(after.onHand).toBe(5);
    expect(qty(after.lots, '2027-03-01')).toBe(5);
    expect(qty(after.lots, '2027-09-01')).toBe(0);
    expect(qty(after.lots, null)).toBe(0);

    const moves = await store().get(`/market/stock/movements?product_id=${id}`).expect(200);
    expect(moves.body.items.map((m: { id: string }) => m.id)).toEqual(
      expect.arrayContaining(before.body.items.map((m: { id: string }) => m.id)),
    );
    const slice = moves.body.items.filter(
      (m: { refId: string | null; kind: string }) =>
        m.refId === counted.body.id && m.kind === 'count',
    );
    expect(slice.reduce((n: number, m: { quantity: number }) => n + m.quantity, 0)).toBe(-7);
    expect(slice.every((m: { shortQuantity: number | null }) => (m.shortQuantity ?? 0) === 0)).toBe(
      true,
    );
  });

  it('creates the dated lot when it is new, and null puts the whole count on no expiry', async () => {
    const id = await product('Plain rice');
    await receive(id, 5, '2027-05-01');
    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 3, expiresOn: '2028-01-20' }] })
      .expect(200);
    let after = await row(id);
    expect(after.onHand).toBe(3);
    expect(qty(after.lots, '2028-01-20')).toBe(3);
    expect(qty(after.lots, '2027-05-01')).toBe(0);

    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 2, expiresOn: null }] })
      .expect(200);
    after = await row(id);
    expect(after.onHand).toBe(2);
    expect(qty(after.lots, null)).toBe(2);
    expect(qty(after.lots, '2028-01-20')).toBe(0);
  });

  it('keeps an employee count until an admin approves it, and keeps sales made since', async () => {
    const id = await product('Pending juice');
    await receive(id, 6, '2027-06-01');
    const pending = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 8, expiresOn: '2027-11-11' }] })
      .expect(200);
    expect(pending.body.status).toBe('pending');
    expect((await row(id)).onHand).toBe(6);

    const queue = await store().get('/market/stock/counts?status=pending').expect(200);
    const saved = queue.body.items.find((c: { id: string }) => c.id === pending.body.id);
    expect(saved.lines).toEqual([
      expect.objectContaining({
        productId: id,
        counted: 8,
        system: 6,
        difference: 2,
        expiresOn: '2027-11-11',
      }),
    ]);

    // Two sold after the count and before the approval are kept: 8 - 2 = 6.
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: id, quantity: 2 }] })
      .expect(200);
    await store()
      .post(`/market/stock/counts/${pending.body.id}/review`)
      .send({ approve: true })
      .expect(200);
    const after = await row(id);
    expect(after.onHand).toBe(6);
    expect(qty(after.lots, '2027-11-11')).toBe(6);
    expect(qty(after.lots, '2027-06-01')).toBe(0);
  });

  it('a count saved before 2026-12-20 (no whole flag) still sets only its lot', async () => {
    const id = await product('Legacy count');
    await receive(id, 4, '2027-03-01');
    await receive(id, 6, '2027-09-01');
    const location = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findFirstOrThrow({ where: { productId: id }, select: { locationId: true } }),
    );
    const legacy = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockCount.create({
        data: {
          organizationId: storeId,
          locationId: location.locationId,
          submittedById: clerk.userId,
          status: 'pending',
          lines: [{ productId: id, counted: 1, system: 4, expiresOn: '2027-03-01' }],
        },
      }),
    );
    await store()
      .post(`/market/stock/counts/${legacy.id}/review`)
      .send({ approve: true })
      .expect(200);
    const after = await row(id);
    expect(qty(after.lots, '2027-03-01')).toBe(1);
    expect(qty(after.lots, '2027-09-01')).toBe(6);
    expect(after.onHand).toBe(7);
  });
});

describe('a count without an expiry is unchanged', () => {
  it('adds the surplus to the no-expiry lot and takes the soonest expiry first', async () => {
    const id = await product('Whole shelf');
    await receive(id, 2, '2026-03-01');
    await receive(id, 5);

    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 10 }] })
      .expect(200);
    let lots = (await row(id)).lots;
    expect(qty(lots, '2026-03-01')).toBe(2);
    expect(qty(lots, null)).toBe(8);
    expect((await row(id)).onHand).toBe(10);

    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 4 }] })
      .expect(200);
    lots = (await row(id)).lots;
    expect(qty(lots, '2026-03-01')).toBe(0);
    expect(qty(lots, null)).toBe(4);
    expect((await row(id)).onHand).toBe(4);
  });

  it('40 + 25 + 0 counted as 1 becomes 1, with movements and no negative lots', async () => {
    const id = await product('Three batches');
    await receive(id, 40, '2027-03-15');
    await receive(id, 25, '2027-04-15');
    expect((await row(id)).onHand).toBe(65);

    const beforeLots = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findMany({ where: { productId: id }, orderBy: { id: 'asc' } }),
    );
    expect(beforeLots.reduce((s, l) => s + l.quantity, 0)).toBe(65);
    const beforeMoves = await store().get(`/market/stock/movements?product_id=${id}`).expect(200);
    const beforeIds = beforeMoves.body.items.map((m: { id: string }) => m.id);

    const counted = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 1 }] })
      .expect(200);
    expect(counted.body.changed).toEqual([{ productId: id, before: 65, counted: 1 }]);
    const after = await row(id);
    expect(after.onHand).toBe(1);
    expect(after.needsCount).toBe(false);
    expect(qty(after.lots, '2027-03-15')).toBe(0);
    expect(qty(after.lots, '2027-04-15')).toBe(1);
    expect(qty(after.lots, null)).toBe(0);

    const afterLots = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findMany({ where: { productId: id }, orderBy: { id: 'asc' } }),
    );
    expect(afterLots.map((l) => l.id)).toEqual(beforeLots.map((l) => l.id));
    expect(afterLots.every((l) => l.quantity >= 0)).toBe(true);
    expect(afterLots.reduce((s, l) => s + l.quantity, 0)).toBe(1);

    const moves = await store().get(`/market/stock/movements?product_id=${id}`).expect(200);
    const ids = moves.body.items.map((m: { id: string }) => m.id);
    expect(ids).toEqual(expect.arrayContaining(beforeIds));
    const slice = moves.body.items.filter(
      (m: { refId: string | null; kind: string }) =>
        m.refId === counted.body.id && m.kind === 'count',
    );
    expect(slice.reduce((n: number, m: { quantity: number }) => n + m.quantity, 0)).toBe(-64);
    expect(slice.every((m: { shortQuantity: number | null }) => (m.shortQuantity ?? 0) === 0)).toBe(
      true,
    );
  });

  it('a count above the total adds the surplus to the no-expiry lot', async () => {
    const id = await product('Surplus milk');
    await receive(id, 40, '2027-03-15');
    await receive(id, 25, '2027-04-15');
    const counted = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 80 }] })
      .expect(200);
    expect(counted.body.changed).toEqual([{ productId: id, before: 65, counted: 80 }]);
    const after = await row(id);
    expect(after.onHand).toBe(80);
    expect(qty(after.lots, '2027-03-15')).toBe(40);
    expect(qty(after.lots, '2027-04-15')).toBe(25);
    expect(qty(after.lots, null)).toBe(15);
    const moves = await store().get(`/market/stock/movements?product_id=${id}`).expect(200);
    const added = moves.body.items.filter(
      (m: { refId: string | null; kind: string }) =>
        m.refId === counted.body.id && m.kind === 'count',
    );
    expect(added).toEqual([
      expect.objectContaining({ quantity: 15, expiresOn: null, shortQuantity: null }),
    ]);
  });

  it('a whole-shelf count clears Needs count and keeps the earlier movements', async () => {
    const id = await product('Short shelf');
    await receive(id, 40, '2027-03-15');
    await receive(id, 25, '2027-04-15');
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: id, quantity: 70 }] })
      .expect(200);
    expect((await row(id)).needsCount).toBe(true);
    const before = await store().get(`/market/stock/movements?product_id=${id}`).expect(200);
    const beforeIds = before.body.items.map((m: { id: string }) => m.id);

    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 1 }] })
      .expect(200);
    const after = await row(id);
    expect(after.onHand).toBe(1);
    expect(after.needsCount).toBe(false);
    expect(after.lots.every((l) => l.quantity >= 0)).toBe(true);
    const moves = await store().get(`/market/stock/movements?product_id=${id}`).expect(200);
    expect(moves.body.items.map((m: { id: string }) => m.id)).toEqual(
      expect.arrayContaining(beforeIds),
    );
    expect(
      moves.body.items
        .filter((m: { kind: string }) => m.kind === 'count')
        .every((m: { shortQuantity: number | null }) => (m.shortQuantity ?? 0) === 0),
    ).toBe(true);
  });

  it('an employee count with no date waits, then sets the whole shelf', async () => {
    const id = await product('Pending shelf');
    await receive(id, 40, '2027-03-15');
    await receive(id, 25, '2027-04-15');
    const pending = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 1 }] })
      .expect(200);
    expect(pending.body.status).toBe('pending');
    expect((await row(id)).onHand).toBe(65);
    const queue = await store().get('/market/stock/counts?status=pending').expect(200);
    const saved = queue.body.items.find((c: { id: string }) => c.id === pending.body.id);
    expect(saved.lines).toEqual([
      expect.objectContaining({ productId: id, counted: 1, system: 65, difference: -64 }),
    ]);
    expect(saved.lines[0].expiresOn).toBeUndefined();
    await store()
      .post(`/market/stock/counts/${pending.body.id}/review`)
      .send({ approve: true })
      .expect(200);
    const after = await row(id);
    expect(after.onHand).toBe(1);
    expect(qty(after.lots, '2027-03-15')).toBe(0);
    expect(qty(after.lots, '2027-04-15')).toBe(1);
  });

  it('rejects an expiry that is not a date, and hides the count from another organization', async () => {
    const id = await product('Guarded');
    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 1, expiresOn: 'March' }] })
      .expect(400);
    const stranger = await api.register('Count Stranger');
    await api
      .as(stranger, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 1, expiresOn: '2027-01-01' }] })
      .expect(404);
  });
});
