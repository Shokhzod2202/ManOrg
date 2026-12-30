/** Decided 2026-12-30: which shelf a product is on, for shops that turn it on. */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { byShelf } from '../../../src/market/shelves.service';
import { Api, auditFor, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let clerk: Session;
let other: Session;
let storeId: string;
let otherId: string;
let rice: string;
let dates: string;
let foreign: string;
const s = () => api.as(admin, storeId);
const staff = () => api.as(clerk, storeId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  other = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Mezana', 'contractor');
  otherId = await api.createOrganization(other, 'Corner', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Clerk');
  const make = async (as: Session, org: string, name: string) =>
    (
      await api
        .as(as, org)
        .post('/market/products')
        .send({ name, halalStatus: 'halal' })
        .expect(201)
    ).body.id as string;
  rice = await make(admin, storeId, 'Rice');
  dates = await make(admin, storeId, 'Dates');
  foreign = await make(other, otherId, 'Foreign tea');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('shelf locations', () => {
  it('sorts labels by letter, then number', () => {
    expect(['B1', 'A10', 'AA1', 'A2', 'A1'].sort(byShelf)).toEqual([
      'A1',
      'A2',
      'A10',
      'B1',
      'AA1',
    ]);
  });

  it('is off until an admin turns it on', async () => {
    expect((await staff().get('/market/shelves').expect(200)).body).toEqual({
      on: false,
      shelves: [],
      items: [],
    });
    const off = await staff()
      .put('/market/shelves/products')
      .send({ shelf: 'A1', productIds: [rice] })
      .expect(409);
    expect(off.body.error.code).toBe('SHELVES_OFF');
    await staff().put('/market/shelves').send({ on: true }).expect(403);
    const on = await s().put('/market/shelves').send({ on: true }).expect(200);
    expect(on.body).toMatchObject({ on: true, shelves: [] });
    expect(on.body.items).toHaveLength(2);
  });

  it('staff put products on a shelf, move them and take them off', async () => {
    const put = (shelf: string | null, productIds: string[]) =>
      staff().put('/market/shelves/products').send({ shelf, productIds });
    const first = await put(' a2 ', [rice, dates]).expect(200);
    expect(first.body.shelf).toBe('A2');
    expect(first.body.items.map((i: { before: string | null }) => i.before)).toEqual([null, null]);
    const moved = await put('A1', [dates]).expect(200);
    expect(moved.body.items).toEqual([{ productId: dates, name: 'Dates', before: 'A2' }]);
    expect((await staff().get('/market/shelves').expect(200)).body.shelves).toEqual(['A1', 'A2']);
    await put(null, [dates]).expect(200);
    const log = await auditFor(dates, { organizationId: storeId, userId: admin.userId });
    expect(log.filter((l) => l.action === 'product.shelf')).toHaveLength(3);
    for (const bad of ['shelf 1', 'A0', 'ABC1', '']) await put(bad, [rice]).expect(400);
    await put('A1', []).expect(400);
  });

  it('turning it off keeps what was recorded', async () => {
    await s().put('/market/shelves').send({ on: false }).expect(200);
    const again = await s().put('/market/shelves').send({ on: true }).expect(200);
    expect(again.body.items.find((i: { productId: string }) => i.productId === rice).shelf).toBe(
      'A2',
    );
  });

  it('stays inside the store', async () => {
    await s()
      .put('/market/shelves/products')
      .send({ shelf: 'A1', productIds: [foreign] })
      .expect(400);
    await api.as(other, storeId).get('/market/shelves').expect(404);
    const dist = await api.register('Dist');
    const distId = await api.createOrganization(dist, 'Food Link', 'distributor');
    await api.as(dist, distId).get('/market/shelves').expect(403);
  });
});
