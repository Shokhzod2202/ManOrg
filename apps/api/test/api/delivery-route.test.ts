/** Decided 2026-12-30: a day's deliveries in the order to drive them. */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let other: Session;
let driver: Session;
let distId: string;
let otherId: string;
let rice: string;
const today = localDate('Asia/Seoul');
const tomorrow = addDays(today, 1);
const stores: Record<string, { id: string; admin: Session }> = {};
const orders: Record<string, string> = {};
const d = () => api.as(admin, distId);
const owner = () => ({ organizationId: distId, userId: admin.userId });
type Stop = { orderId: string; store: { name: string }; delivered: boolean; addedLater: boolean };
const names = (r: { body: { stops: Stop[] } }) => r.body.stops.map((s) => s.store.name);

async function order(store: string, date: string, more: { driverId?: string } = {}) {
  const o = await asOwner(owner(), (tx) =>
    tx.order.create({
      data: {
        organizationId: distId,
        contractorOrgId: stores[store]!.id,
        deliveryDate: new Date(`${date}T00:00:00Z`),
        placedById: stores[store]!.admin.userId,
        ...more,
        lines: { create: [{ productId: rice, productName: 'Rice', quantity: 4 }] },
      },
    }),
  );
  return o.id;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Dist Admin');
  other = await api.register('Other Dist');
  distId = await api.createOrganization(admin, 'Food Link', 'distributor');
  otherId = await api.createOrganization(other, 'Olive House', 'distributor');
  driver = await api.hireEmployee(distId, admin, 'Driver Dilshod');
  const places = {
    East: [37.4, 126.71],
    Far: [37.4, 126.8],
    North: [37.5, 126.8],
    West: [37.5, 126.7],
    Nowhere: null,
  } as const;
  for (const [name, at] of Object.entries(places)) {
    const boss = await api.register(`${name} Admin`);
    const id = await api.createOrganization(boss, name, 'contractor');
    const link = await api.as(boss, id).post(`/organizations/${distId}/applications`).expect(201);
    await d().post(`/applications/${link.body.id}/approve`).expect(200);
    if (at)
      await asOwner({ organizationId: id, userId: boss.userId }, (tx) =>
        tx.organization.update({
          where: { id },
          data: { latitude: at[0], longitude: at[1] },
        }),
      );
    stores[name] = { id, admin: boss };
  }
  await asOwner(owner(), (tx) =>
    tx.organization.update({ where: { id: distId }, data: { latitude: 37.4, longitude: 126.7 } }),
  );
  rice = (
    await d()
      .post('/market/products')
      .send({ name: 'Rice', halalStatus: 'halal', anchorPrice: 1000 })
      .expect(201)
  ).body.id;
  for (const s of ['North', 'East', 'West', 'Far', 'Nowhere'])
    orders[s] = await order(
      s,
      today,
      s === 'North' || s === 'West' ? { driverId: driver.userId } : {},
    );
  orders.later = await order('East', tomorrow);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('the day’s deliveries in driving order', () => {
  it('goes round from the seller’s own place; a store without a place is listed apart', async () => {
    const r = await d().get('/orders/route').expect(200);
    expect(r.body).toMatchObject({
      date: today,
      days: [
        { date: today, stops: 5 },
        { date: tomorrow, stops: 1 },
      ],
      drivers: [{ id: driver.userId, name: 'Driver Dilshod', stops: 2 }],
      start: { name: 'Food Link', latitude: 37.4, longitude: 126.7 },
      arranged: false,
    });
    expect(names(r)).toEqual(['East', 'Far', 'North', 'West']);
    expect(r.body.unplaced.map((s: Stop) => s.store.name)).toEqual(['Nowhere']);
    expect(r.body.stops[0]).toMatchObject({ units: 4, products: 1, legMetres: 883 });
    expect(JSON.stringify(r.body)).not.toContain('1000,');
  });

  it('of one driver, or another day', async () => {
    const one = await api
      .as(driver, distId)
      .get(`/orders/route?driver_id=${driver.userId}`)
      .expect(200);
    expect(names(one).sort()).toEqual(['North', 'West']);
    expect(names(await d().get(`/orders/route?date=${tomorrow}`).expect(200))).toEqual(['East']);
  });

  it('keeps a person’s own order; a new order comes last; shortest brings it back', async () => {
    const body = {
      date: today,
      order: 'mine',
      orderIds: [orders.West, orders.Far, orders.East],
    };
    await d()
      .put('/orders/route')
      .send({ ...body, orderIds: [orders.later] })
      .expect(400);
    await d()
      .put('/orders/route')
      .send({ ...body, orderIds: [orders.West, orders.West] })
      .expect(400);
    const r = await d().put('/orders/route').send(body).expect(200);
    expect(r.body.arranged).toBe(true);
    expect(names(r)).toEqual(['West', 'Far', 'East', 'North']);
    expect(r.body.stops.map((s: Stop) => s.addedLater)).toEqual([false, false, false, true]);
    const log = await auditFor(distId, owner());
    expect(log.map((l) => l.action)).toContain('order.route');
    const back = await d()
      .put('/orders/route')
      .send({ ...body, order: 'shortest' })
      .expect(200);
    expect(names(back)).toEqual(['East', 'Far', 'North', 'West']);
  });

  it('a delivered stop keeps its place, and the day stays until all is delivered', async () => {
    const saved = await d()
      .put(`/deliveries/${stores.Far!.id}/${today}`)
      .send({ lines: [{ productId: rice, deliveredQuantity: 4 }] })
      .expect(200);
    await d().post(`/deliveries/${saved.body.id}/complete`).expect(200);
    const r = await d().get('/orders/route').expect(200);
    expect(r.body.stops.map((s: Stop) => [s.store.name, s.delivered])).toEqual([
      ['East', false],
      ['Far', true],
      ['North', false],
      ['West', false],
    ]);
    expect(r.body.days[0]).toEqual({ date: today, stops: 4 });
  });

  it('a driver arranges only their own stops; nobody else sees or changes the route', async () => {
    const put = (ids: (string | undefined)[]) => ({ date: today, order: 'mine', orderIds: ids });
    await api
      .as(driver, distId)
      .put('/orders/route')
      .send(put([orders.West, orders.North]))
      .expect(200);
    await api
      .as(driver, distId)
      .put('/orders/route')
      .send(put([orders.West, orders.East]))
      .expect(403);
    await api.as(other, distId).get('/orders/route').expect(404);
    await api.as(stores.East!.admin, stores.East!.id).get('/orders/route').expect(403);
    const mine = await api.as(other, otherId).get(`/orders/route?date=${today}`).expect(200);
    expect(mine.body).toMatchObject({ stops: [], unplaced: [], days: [] });
    await api
      .as(other, otherId)
      .put('/orders/route')
      .send(put([orders.West]))
      .expect(400);
  });
});
