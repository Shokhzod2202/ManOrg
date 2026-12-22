/**
 * Decided 2026-12-22 (owner: "Near expiry (4) but 0 Expiring. Find bugs in Store Stock
 * management"): the Expiring tile counts expired stock too, a count without a date leaves no
 * negative batch behind, a count lists each item once, and an adjustment's batch must be the
 * item's own.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let storeId: string;
let otherStoreId: string;

const store = () => api.as(admin, storeId);
const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
const owner = () => ({ organizationId: storeId, userId: admin.userId });

async function product(name: string) {
  return (await store().post('/market/products').send({ name, anchorPrice: 1000 }).expect(201)).body
    .id as string;
}
async function receive(productId: string, quantity: number, expiresOn?: string) {
  await store()
    .post('/market/stock/receive')
    .send({ lines: [{ productId, quantity, ...(expiresOn ? { expiresOn } : {}) }] })
    .expect(200);
}
const lots = (productId: string) =>
  asOwner(owner(), (tx) =>
    tx.stockLot.findMany({ where: { productId }, select: { id: true, quantity: true } }),
  );

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Reliable Admin');
  storeId = await api.createOrganization(admin, 'Reliable Mart', 'contractor');
  otherStoreId = await api.createOrganization(admin, 'Other Mart', 'contractor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('one Expiring number', () => {
  it('the tile, its filter and the Near expiry tab count the same items', async () => {
    const soon = await product('Soon milk');
    const gone = await product('Expired labneh');
    const later = await product('Later rice');
    await receive(soon, 5, day(3));
    await receive(gone, 50, day(-3));
    await receive(later, 10, day(60));

    const status = (await store().get('/market/stock/status').expect(200)).body;
    const near = (await store().get('/market/stock/expiring').expect(200)).body;
    const nearItems = new Set(near.items.map((i: { product: { id: string } }) => i.product.id));
    expect(nearItems).toEqual(new Set([soon, gone]));
    expect(status.summary.expiring).toBe(2);
    expect(status.summary.expired).toBe(1);
    const filtered = (await store().get('/market/stock/status?only=expiring').expect(200)).body;
    expect(filtered.items.map((i: { productId: string }) => i.productId).sort()).toEqual(
      [soon, gone].sort(),
    );
  });

  it('another store sees none of them', async () => {
    const r = await api.as(admin, otherStoreId).get('/market/stock/status').expect(200);
    expect(r.body.summary.expiring).toBe(0);
  });
});

describe('a count without a date leaves no negative batch', () => {
  it('a dated lot of 4 and an undated lot of -4 counted as 0 is 0 everywhere', async () => {
    const id = await product('Ghost yoghurt');
    await receive(id, 4, day(2));
    await receive(id, 1);
    // Old data: a short sale before 2026-12-15 could leave a lot below zero.
    const plain = await asOwner(owner(), (tx) =>
      tx.stockLot.findFirstOrThrow({ where: { productId: id, expiresOn: null } }),
    );
    await asOwner(owner(), (tx) =>
      tx.stockLot.update({ where: { id: plain.id }, data: { quantity: -4 } }),
    );
    // Total 0, yet the dated lot of 4 made it Expiring.
    const r = await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 0 }] })
      .expect(200);
    expect(r.body.changed).toEqual([{ productId: id, before: 0, counted: 0 }]);
    expect((await lots(id)).every((l) => l.quantity === 0)).toBe(true);
    const near = (await store().get('/market/stock/expiring').expect(200)).body;
    expect(near.items.some((i: { product: { id: string } }) => i.product.id === id)).toBe(false);
    const row = (await store().get('/market/stock').expect(200)).body.items.find(
      (i: { productId: string }) => i.productId === id,
    );
    expect(row.needsCount).toBe(false);
  });

  it('counted 6 over a negative lot is 6 on hand, nothing negative', async () => {
    const id = await product('Ghost cheese');
    await receive(id, 3, day(20));
    await receive(id, 1);
    const plain = await asOwner(owner(), (tx) =>
      tx.stockLot.findFirstOrThrow({ where: { productId: id, expiresOn: null } }),
    );
    await asOwner(owner(), (tx) =>
      tx.stockLot.update({ where: { id: plain.id }, data: { quantity: -5 } }),
    );
    await store()
      .post('/market/stock/count')
      .send({ lines: [{ productId: id, counted: 6 }] })
      .expect(200);
    const all = await lots(id);
    expect(all.reduce((n, l) => n + l.quantity, 0)).toBe(6);
    expect(all.some((l) => l.quantity < 0)).toBe(false);
  });
});

describe('validation', () => {
  it('rejects an item listed twice in one count', async () => {
    const id = await product('Twice bread');
    const r = await store()
      .post('/market/stock/count')
      .send({
        lines: [
          { productId: id, counted: 3 },
          { productId: id, counted: 4 },
        ],
      })
      .expect(400);
    expect(JSON.stringify(r.body)).toContain('already in the count');
  });

  it("rejects an adjustment on another item's batch", async () => {
    const a = await product('Batch owner');
    const b = await product('Batch thief');
    await receive(a, 5, day(30));
    const lot = (await lots(a))[0]!;
    await store()
      .post('/market/stock/adjust')
      .send({ productId: b, lotId: lot.id, quantity: 2, reason: 'found' })
      .expect(400);
    expect((await lots(b)).length).toBe(0);
  });
});
