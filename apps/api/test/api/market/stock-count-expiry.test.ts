/**
 * Decided 2026-12-15: a count may name one lot by expiry. Null is the lot with no expiry
 * date. Leaving expiry out still adjusts the whole amount on hand, and a logged count
 * still clears needsCount.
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

describe('a count with an expiry applies to that lot', () => {
  it('sets the named lot and leaves the others, and creates the lot when it is missing', async () => {
    const id = await product('Dated yogurt');
    await receive(id, 4, '2027-03-01');
    await receive(id, 6, '2027-09-01');

    const counted = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 1, expiresOn: '2027-03-01' }] })
      .expect(200);
    expect(counted.body.status).toBe('approved');
    let lots = (await row(id)).lots;
    expect(qty(lots, '2027-03-01')).toBe(1);
    expect(qty(lots, '2027-09-01')).toBe(6);

    const created = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 3, expiresOn: '2028-01-20' }] })
      .expect(200);
    expect(created.body.changed).toEqual([
      expect.objectContaining({ productId: id, expiresOn: '2028-01-20' }),
    ]);
    lots = (await row(id)).lots;
    expect(qty(lots, '2028-01-20')).toBe(3);
    expect(qty(lots, '2027-03-01')).toBe(1);
    expect(qty(lots, '2027-09-01')).toBe(6);
  });

  it('null expiry is the lot with no expiry date, created when it is missing', async () => {
    const id = await product('Plain rice');
    await receive(id, 5, '2027-05-01');
    const before = await row(id);
    expect(qty(before.lots, null)).toBe(0);

    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 2, expiresOn: null }] })
      .expect(200);
    const after = await row(id);
    expect(qty(after.lots, null)).toBe(2);
    expect(qty(after.lots, '2027-05-01')).toBe(5);
    expect(after.onHand).toBe(7);
  });

  it('does not fill a different negative lot when the count names one expiry', async () => {
    const id = await product('Short milk');
    await receive(id, 4, '2027-04-01');
    await receive(id, 1);
    const plain = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findFirstOrThrow({ where: { productId: id, expiresOn: null } }),
    );
    await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.update({ where: { id: plain.id }, data: { quantity: -3 } }),
    );

    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 9, expiresOn: '2027-04-01' }] })
      .expect(200);
    const lots = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
      tx.stockLot.findMany({ where: { productId: id } }),
    );
    expect(lots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: plain.id, quantity: -3 }),
        expect.objectContaining({ quantity: 9 }),
      ]),
    );
  });

  it('still clears Needs count', async () => {
    const id = await product('Counted bread');
    await receive(id, 2, '2027-02-01');
    await store()
      .post('/market/stock/out')
      .send({ kind: 'sale', lines: [{ productId: id, quantity: 5 }] })
      .expect(200);
    expect((await row(id)).needsCount).toBe(true);

    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 4, expiresOn: '2027-02-01' }] })
      .expect(200);
    const after = await row(id);
    expect(after.needsCount).toBe(false);
    expect(qty(after.lots, '2027-02-01')).toBe(4);
  });

  it('keeps an employee count until an admin approves it onto that lot', async () => {
    const id = await product('Pending juice');
    await receive(id, 2, '2027-06-01');
    const pending = await api
      .as(clerk, storeId)
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 8, expiresOn: '2027-11-11' }] })
      .expect(200);
    expect(pending.body.status).toBe('pending');
    expect(qty((await row(id)).lots, '2027-06-01')).toBe(2);
    expect(qty((await row(id)).lots, '2027-11-11')).toBe(0);

    const queue = await store().get('/market/stock/counts?status=pending').expect(200);
    const saved = queue.body.items.find((c: { id: string }) => c.id === pending.body.id);
    expect(saved.lines).toEqual([
      expect.objectContaining({
        productId: id,
        counted: 8,
        system: 0,
        difference: 8,
        expiresOn: '2027-11-11',
      }),
    ]);

    await store()
      .post(`/market/stock/counts/${pending.body.id}/review`)
      .send({ approve: true })
      .expect(200);
    const after = await row(id);
    expect(qty(after.lots, '2027-11-11')).toBe(8);
    expect(qty(after.lots, '2027-06-01')).toBe(2);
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
