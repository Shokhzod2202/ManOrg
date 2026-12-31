/** Roadmap "Pre-order and pickup": a client orders ahead, the store answers, nothing is paid yet. */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let other: Session;
let client: Session;
let stranger: Session;
let storeId: string;
let otherId: string;
let bread: string;
let hidden: string;

const adm = () => api.as(owner, storeId);
const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

async function signUp(name: string, phone: string): Promise<Session> {
  const email = `${name.toLowerCase()}@client.test`;
  const res = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name, email, password: 'Password123!', phone })
    .expect(201);
  return {
    userId: res.body.user.id,
    email,
    name,
    accessToken: res.body.tokens.accessToken,
    refreshToken: res.body.tokens.refreshToken,
  };
}
const place = (who: Session, body: object) =>
  api.as(who).post(`/client/stores/${storeId}/pickup-orders`).send(body);
const notices = (userId: string, type: string) =>
  asOwner({ organizationId: storeId, userId }, (tx) =>
    tx.notification.findMany({ where: { userId, type }, orderBy: { createdAt: 'asc' } }),
  );

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Owner');
  other = await api.register('Other');
  storeId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
  staff = await api.hireEmployee(storeId, owner, 'Clerk');
  client = await signUp('Malika', '010-1234-5678');
  stranger = await signUp('Jasur', '010-2222-3333');
  const make = async (name: string, price: number) =>
    (await adm().post('/market/products').send({ name, anchorPrice: price }).expect(201)).body
      .id as string;
  bread = await make('Bread', 3000);
  hidden = await make('Not shown', 5000);
  await adm().post('/checkout/new-products').send({ productId: bread }).expect(201);
  const link = (await adm().post('/checkout/link').send({}).expect(201)).body.link;
  const token = link.token ?? String(link.url).split('/').pop();
  await api.as(client).post(`/client/join/${storeId}/${token}`).send({}).expect(200);
});
afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('orders for pickup', () => {
  let id: string;
  const lines = () => [{ productId: bread, quantity: 2 }];

  it('is off until an admin turns it on', async () => {
    expect((await api.as(client).get(`/client/stores/${storeId}`).expect(200)).body.pickup).toBe(
      false,
    );
    const r = await place(client, { lines: lines(), pickupAt: soon(60) }).expect(409);
    expect(r.body.error.code).toBe('PICKUP_OFF');
    await api
      .as(staff, storeId)
      .put('/checkout/pickup-orders/switch')
      .send({ enabled: true })
      .expect(403);
    await adm().put('/checkout/pickup-orders/switch').send({ enabled: true }).expect(200);
    expect((await api.as(client).get(`/client/stores/${storeId}`).expect(200)).body.pickup).toBe(
      true,
    );
    expect((await adm().get('/checkout/summary').expect(200)).body).toMatchObject({
      pickup: true,
      pickupOrders: 0,
    });
  });

  it('takes an order at the price shown, and tells the staff', async () => {
    const r = await place(client, { lines: lines(), pickupAt: soon(60), note: 'Sliced' }).expect(
      201,
    );
    id = r.body.order.id;
    expect(r.body.order).toMatchObject({
      status: 'placed',
      total: 6000,
      note: 'Sliced',
      store: { name: 'Halal Mart' },
      lines: [{ name: 'Bread', quantity: 2, unitPrice: 3000, lineTotal: 6000 }],
    });
    expect(await notices(staff.userId, 'checkout.pickup_order')).toHaveLength(1);
    expect((await adm().get('/checkout/summary').expect(200)).body.pickupOrders).toBe(1);
  });

  it('refuses what cannot be prepared', async () => {
    const bad = (body: object, code: number, who = client) => place(who, body).expect(code);
    const early = await bad({ lines: lines(), pickupAt: soon(5) }, 400);
    expect(early.body.error.fields.pickupAt).toBeDefined();
    await bad({ lines: lines(), pickupAt: soon(60 * 24 * 8) }, 400);
    await bad({ lines: [], pickupAt: soon(60) }, 400);
    await bad({ lines: [...lines(), ...lines()], pickupAt: soon(60) }, 400);
    await bad({ lines: [{ productId: hidden, quantity: 1 }], pickupAt: soon(60) }, 404);
    await bad({ lines: lines(), pickupAt: soon(60) }, 404, stranger);
    await bad({ lines: lines(), pickupAt: soon(60) }, 403, owner);
  });

  it('shows it only to that client and that store', async () => {
    const list = async (who: Session, org?: string) =>
      (
        await api
          .as(who, org)
          .get(org ? '/checkout/pickup-orders' : '/client/pickup-orders')
          .expect(200)
      ).body.orders;
    expect(await list(client)).toHaveLength(1);
    expect(await list(stranger)).toEqual([]);
    expect(await list(other, otherId)).toEqual([]);
    expect((await list(staff, storeId))[0].client.name).toBe('Malika');
    await api.as(stranger).post(`/client/pickup-orders/${id}/cancel`).send({}).expect(404);
    await api.as(stranger).post(`/client/pickup-orders/${id}/basket`).send({}).expect(404);
    await api
      .as(other, otherId)
      .post(`/checkout/pickup-orders/${id}/answer`)
      .send({ status: 'ready' })
      .expect(404);
  });

  const answer = (body: object, orderId = id) =>
    api.as(staff, storeId).post(`/checkout/pickup-orders/${orderId}/answer`).send(body);

  it('is made ready once, and the client hears it', async () => {
    expect((await answer({ status: 'ready' }).expect(200)).body.order.status).toBe('ready');
    expect((await answer({ status: 'ready' }).expect(409)).body.error.code).toBe('PICKUP_CLOSED');
    const told = await notices(client.userId, 'client.pickup_order');
    expect(told).toHaveLength(1);
    expect(told[0]!.payload).toMatchObject({ status: 'ready' });
  });

  it('goes into the basket once, at today’s price', async () => {
    await adm().post('/checkout/app-prices').send({ productId: bread, price: 2500 }).expect(201);
    for (let i = 0; i < 2; i++) {
      const r = await api
        .as(client)
        .post(`/client/pickup-orders/${id}/basket`)
        .send({})
        .expect(200);
      expect(r.body).toMatchObject({ skipped: 0, basket: { total: 5000, itemCount: 2 } });
    }
  });

  it('is closed when handed over, and audited', async () => {
    await answer({ status: 'collected' }).expect(200);
    await answer({ status: 'declined', reason: 'Late' }).expect(409);
    await api.as(client).post(`/client/pickup-orders/${id}/cancel`).send({}).expect(409);
    await api.as(client).post(`/client/pickup-orders/${id}/basket`).send({}).expect(409);
    const done = (await adm().get('/checkout/pickup-orders?filter=done').expect(200)).body;
    expect(done.orders.map((o: { status: string }) => o.status)).toEqual(['collected']);
    const audit = await auditFor(id, { organizationId: storeId, userId: owner.userId });
    expect(audit.map((a) => a.action)).toEqual([
      'pickup_order.place',
      'pickup_order.ready',
      'pickup_order.collected',
    ]);
  });

  it('can be declined with a reason, or cancelled by the client', async () => {
    const a = (await place(client, { lines: lines(), pickupAt: soon(90) }).expect(201)).body.order;
    await answer({ status: 'declined' }, a.id).expect(400);
    await answer({ status: 'declined', reason: 'Sold out' }, a.id).expect(200);
    const mine = (await api.as(client).get('/client/pickup-orders').expect(200)).body.orders;
    expect(mine[0]).toMatchObject({ status: 'declined', declineReason: 'Sold out' });
    const b = (await place(client, { lines: lines(), pickupAt: soon(90) }).expect(201)).body.order;
    await api.as(client).post(`/client/pickup-orders/${b.id}/cancel`).send({}).expect(200);
    const told = await notices(staff.userId, 'checkout.pickup_order');
    expect(told.at(-1)!.payload).toMatchObject({ cancelled: true });
  });

  it('keeps to five open orders for one client', async () => {
    for (let i = 0; i < 5; i++)
      await place(client, { lines: lines(), pickupAt: soon(60) }).expect(201);
    const r = await place(client, { lines: lines(), pickupAt: soon(60) }).expect(409);
    expect(r.body.error.code).toBe('TOO_MANY_OPEN');
  });
});
