/** Decided 2026-12-30: what a seller delivered by store and product, against the days before. */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let dist: Session;
let dist2: Session;
let driver: Session;
let shops: { id: string; admin: Session }[];
let distId: string;
let dist2Id: string;
let rice: string;
let dates: string;
const today = localDate('Asia/Seoul');
const seller = () => api.as(dist, distId);

interface Row {
  id: string;
  name: string;
  total: number;
  units: number;
  previousTotal: number;
  change: number | null;
  lastOn: string;
}

async function deliver(storeId: string, ago: number, lines: [string, number][]) {
  const date = addDays(today, -ago);
  const saved = await seller()
    .put(`/deliveries/${storeId}/${date}`)
    .send({
      lines: lines.map(([productId, deliveredQuantity]) => ({ productId, deliveredQuantity })),
    })
    .expect(200);
  await seller().post(`/deliveries/${saved.body.id}/complete`).expect(200);
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  dist = await api.register('Dist Admin');
  dist2 = await api.register('Other Dist');
  distId = await api.createOrganization(dist, 'Food Link', 'distributor');
  dist2Id = await api.createOrganization(dist2, 'Olive House', 'distributor');
  driver = await api.hireEmployee(distId, dist, 'Driver');
  shops = [];
  for (const name of ['Corner Mart', 'Far Mart', 'New Mart']) {
    const admin = await api.register(`${name} Admin`);
    const id = await api.createOrganization(admin, name, 'contractor');
    const link = await api.as(admin, id).post(`/organizations/${distId}/applications`).expect(201);
    await seller().post(`/applications/${link.body.id}/approve`).expect(200);
    shops.push({ id, admin });
  }
  const make = async (name: string, anchorPrice: number) =>
    (
      await seller()
        .post('/market/products')
        .send({ name, halalStatus: 'halal', anchorPrice })
        .expect(201)
    ).body.id as string;
  rice = await make('Rice', 1000);
  dates = await make('Dates', 5000);
  const [corner, far, fresh] = shops as [(typeof shops)[0], (typeof shops)[0], (typeof shops)[0]];
  // The 30 days before.
  await deliver(corner.id, 40, [[rice, 100]]);
  await deliver(far.id, 45, [[dates, 10]]);
  // The last 30 days.
  await deliver(corner.id, 5, [
    [rice, 60],
    [dates, 2],
  ]);
  await deliver(fresh.id, 1, [[rice, 10]]);
  // Too old to count.
  await deliver(corner.id, 100, [[rice, 500]]);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('what was delivered, against the days before', () => {
  it('per store and product, also the store that stopped buying', async () => {
    const r = await seller().get('/market/delivery-trends').expect(200);
    expect(r.body).toMatchObject({
      days: 30,
      from: addDays(today, -29),
      to: today,
      previous: { from: addDays(today, -59), to: addDays(today, -30) },
      total: 80_000,
      units: 72,
      previousTotal: 150_000,
      change: -47,
    });
    expect(r.body.byDate).toHaveLength(30);
    expect(r.body.byDate.at(-2)).toEqual({ date: addDays(today, -1), total: 10_000 });
    expect(
      (r.body.stores as Row[]).map((s) => [s.name, s.total, s.previousTotal, s.change]),
    ).toEqual([
      ['Corner Mart', 70_000, 100_000, -30],
      ['New Mart', 10_000, 0, null],
      ['Far Mart', 0, 50_000, -100],
    ]);
    expect(r.body.stores[2].lastOn).toBe(addDays(today, -45));
    expect((r.body.products as Row[]).map((p) => [p.name, p.total, p.units])).toEqual([
      ['Rice', 70_000, 70],
      ['Dates', 10_000, 2],
    ]);
  });

  it('of one store or one product, over other days', async () => {
    const one = await seller().get(`/market/delivery-trends?storeId=${shops[0]!.id}`).expect(200);
    expect((one.body.products as Row[]).map((p) => p.name)).toEqual(['Rice', 'Dates']);
    expect(one.body.stores).toHaveLength(1);
    const product = await seller()
      .get(`/market/delivery-trends?productId=${dates}&days=90`)
      .expect(200);
    expect(product.body).toMatchObject({ total: 60_000, previousTotal: 0, change: null });
    await seller().get('/market/delivery-trends?days=3').expect(400);
  });

  it('is for the seller’s admins only, each seller its own', async () => {
    const path = '/market/delivery-trends';
    await api.as(driver, distId).get(path).expect(403);
    await api.as(shops[0]!.admin, shops[0]!.id).get(path).expect(403);
    await api.as(dist2, distId).get(path).expect(404);
    const other = await api.as(dist2, dist2Id).get(`${path}?storeId=${shops[0]!.id}`).expect(200);
    expect(other.body).toMatchObject({ total: 0, previousTotal: 0, stores: [], products: [] });
  });
});
