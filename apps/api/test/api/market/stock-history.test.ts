/** Owner, 2027-01-01 (Stock Statistics): how much was in stock on each day. */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let clerk: Session;
let other: Session;
let storeId: string;
let otherId: string;
let milk: string;
let tea: string;

const url = '/market/stock/history';
const store = () => api.as(admin, storeId);
const last = async (query: string) =>
  (await store().get(`${url}?${query}`).expect(200)).body.days as {
    date: string;
    received: number;
    sold: number;
    other: number;
    onHand: number;
  }[];

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Stock Admin');
  other = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Corner Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
  clerk = await api.hireEmployee(storeId, admin, 'Clerk');
  const make = async (name: string) =>
    (await store().post('/market/products').send({ name, anchorPrice: 1000 }).expect(201)).body
      .id as string;
  milk = await make('Milk 1 L');
  tea = await make('Green tea');
  const receive = (productId: string, quantity: number) =>
    store()
      .post('/market/stock/receive')
      .send({ lines: [{ productId, quantity }] })
      .expect(200);
  await receive(milk, 20);
  await receive(tea, 5);
  // The milk came in two days ago.
  await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
    tx.stockMovement.updateMany({
      where: { productId: milk },
      data: { occurredAt: new Date(Date.now() - 2 * 86_400_000) },
    }),
  );
  const out = (kind: string, productId: string, quantity: number) =>
    store()
      .post('/market/stock/out')
      .send({ kind, lines: [{ productId, quantity }] })
      .expect(200);
  await out('sale', milk, 6);
  await out('waste', milk, 1);
  // More tea than there is: only what was there left the shelf.
  await out('sale', tea, 8);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('stock by day', () => {
  it('shows one product day by day, each movement on the day it happened', async () => {
    const days = await last(`days=4&productId=${milk}`);
    expect(days.map((d) => d.onHand)).toEqual([0, 20, 20, 13]);
    expect(days[1]).toMatchObject({ received: 20, sold: 0, other: 0 });
    expect(days[3]).toMatchObject({ received: 0, sold: 6, other: -1 });
  });

  it('adds up the whole store, and a short sale takes only what was there', async () => {
    const days = await last('days=2');
    expect(days.map((d) => d.onHand)).toEqual([20, 13]);
    expect(days[1]).toMatchObject({ received: 5, sold: 11, other: -1 });
  });

  it('opens on 30 days', async () => {
    const b = (await api.as(clerk, storeId).get(url).expect(200)).body;
    expect(b.days).toHaveLength(30);
    expect(b.days[29].date).toBe(b.asOf);
    expect(b.product).toBeNull();
  });

  it('is only the organization’s own, and refuses what makes no sense', async () => {
    await api.http.get(`/api/v1${url}`).expect(401);
    await api.as(other, storeId).get(url).expect(404);
    await api.as(other, otherId).get(`${url}?productId=${milk}`).expect(404);
    expect(
      (await api.as(other, otherId).get(`${url}?days=2`).expect(200)).body.days[1].onHand,
    ).toBe(0);
    await store().get(`${url}?days=0`).expect(400);
    await store().get(`${url}?days=400`).expect(400);
    await store().get(`${url}?productId=x`).expect(400);
  });
});
