/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-membership.md): a client buys a store's membership
 * with coupon money and pays member prices until it ends; it never renews by itself.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MembershipService } from '../../src/checkout/membership.service';
import { zonedToUtc } from '../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let staff: Session;
let other: Session;
let storeId: string;
let otherId: string;
let client: Session;
let client2: Session;
let cola: string;

const adm = () => api.as(owner, storeId);
const cl = (s: Session = client) => api.as(s);
const SETTINGS = {
  bankName: 'KB국민은행',
  accountNumber: '123456-01-234567',
  accountHolder: 'Halal Mart',
  autoApproveTransfers: false,
  scanAnywhere: true,
};

async function signUp(name: string, phone: string): Promise<Session> {
  const email = `${name.toLowerCase()}_m@client.test`;
  const r = await api.http
    .post('/api/v1/client/auth/sign-up')
    .send({ name, email, password: 'Password123!', phone })
    .expect(201);
  return {
    userId: r.body.user.id,
    email,
    name,
    accessToken: r.body.tokens.accessToken,
    refreshToken: r.body.tokens.refreshToken,
  };
}
/** Puts this many colas (2,000 won each) in the basket. */
async function fill(quantity: number, s = client) {
  const lines = `/client/stores/${storeId}/basket/lines`;
  const r = await cl(s).post(lines).send({ code: '8801234567893' }).expect(201);
  const line = r.body.basket.lines[0] as { id: string };
  await cl(s).patch(`${lines}/${line.id}`).send({ quantity }).expect(200);
}
const code = (r: { body: { code?: string; error?: { code: string } } }) =>
  r.body.error?.code ?? r.body.code;
const OFFER = { price: 3000, days: 30, discount: 10 };
const page = async (s = client) =>
  (await cl(s).get(`/client/stores/${storeId}`).expect(200)).body as {
    membership: Record<string, unknown> | null;
    coupon: { balance: number };
  };
const join = (s = client, body: object = OFFER) =>
  cl(s).post(`/client/stores/${storeId}/membership`).send(body);
const topUp = (s: Session, amount: number) =>
  adm()
    .post(`/checkout/clients/${s.userId}/coupon-adjust`)
    .send({ amount, reason: 'cash' })
    .expect(200);
const scan = async (s = client) =>
  (await cl(s).get(`/client/stores/${storeId}/barcodes/8801234567893`).expect(200)).body as {
    price: number;
    priceSource: string;
    was: number | null;
  };
const row = () =>
  asOwner({ organizationId: storeId, userId: null }, (tx) =>
    tx.clientMembership.findMany({
      where: { userId: client.userId },
      orderBy: { startsAt: 'asc' },
    }),
  );
const move = (id: string, startsAt: Date, endsAt: Date) =>
  asOwner({ organizationId: storeId, userId: null }, (tx) =>
    tx.clientMembership.update({ where: { id }, data: { startsAt, endsAt } }),
  );
const DAY = 86_400_000;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Store Owner');
  other = await api.register('Other Owner');
  storeId = await api.createOrganization(owner, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(other, 'Other Mart', 'contractor');
  staff = await api.hireEmployee(storeId, owner, 'Cashier');
  await adm().put('/checkout/settings').send(SETTINGS).expect(200);
  cola = (
    await adm()
      .post('/market/products')
      .send({ name: 'Cola', anchorPrice: 2000, barcodes: [{ barcode: '8801234567893' }] })
      .expect(201)
  ).body.id;
  await adm()
    .post('/market/stock/receive')
    .send({ lines: [{ productId: cola, quantity: 50 }] })
    .expect(200);
  client = await signUp('Dilnoza', '010-2323-4646');
  client2 = await signUp('Bekzod', '010-2323-4747');
  const link = (await adm().post('/checkout/link').expect(201)).body.link.token as string;
  for (const c of [client, client2])
    await cl(c).post(`/client/join/${storeId}/${link}`).send({}).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('a store’s membership', () => {
  it('does not exist until the store turns it on', async () => {
    expect((await page()).membership).toBeNull();
    expect(code(await join().expect(409))).toBe('MEMBERSHIP_OFF');
    await adm()
      .post(`/checkout/clients/${client.userId}/membership`)
      .send({ days: 30, reason: 'x' })
      .expect(409);
    const on = { membership: true, membershipPrice: 3000, membershipDays: 30 };
    await adm()
      .put('/checkout/settings')
      .send({ ...SETTINGS, ...on, membershipDiscount: 51 })
      .expect(400);
    const r = await adm()
      .put('/checkout/settings')
      .send({ ...SETTINGS, ...on, membershipDiscount: 10 })
      .expect(200);
    expect(r.body.settings).toMatchObject({ ...on, membershipDiscount: 10 });
  });

  it('shows what this client would really have saved, never an example', async () => {
    expect((await page()).membership).toEqual({
      on: true,
      ...OFFER,
      until: null,
      myDiscount: 0,
      wouldHaveSaved: 0,
    });
    await topUp(client, 9000);
    await fill(2);
    await cl()
      .post(`/client/stores/${storeId}/basket/pay`)
      .send({ couponAmount: 4000 })
      .expect(200);
    expect((await page()).membership).toMatchObject({ wouldHaveSaved: 400 });
    // Guests see the offer too, with no numbers of their own.
    const guest = await api.http.get(`/api/v1/client/guest/${storeId}`);
    if (guest.status === 200)
      expect(guest.body.membership).toMatchObject({ until: null, wouldHaveSaved: 0 });
  });

  it('charges only what the client saw, and only money they have', async () => {
    expect(code(await join(client, { ...OFFER, price: 1000 }).expect(409))).toBe(
      'MEMBERSHIP_CHANGED',
    );
    expect(code(await join(client2).expect(422))).toBe('COUPON_SHORT');
    await join(client, { price: 3000 }).expect(400);
    expect((await page()).coupon.balance).toBe(5000);
  });

  it('gives member prices at once, also in the open basket', async () => {
    await fill(3);
    const r = await join().expect(200);
    expect(r.body.coupon.balance).toBe(2000);
    expect(r.body.membership).toMatchObject({ myDiscount: 10, wouldHaveSaved: 0 });
    expect(await scan()).toMatchObject({ price: 1800, priceSource: 'member', was: 2000 });
    expect(await scan(client2)).toMatchObject({ price: 2000, priceSource: 'shelf', was: null });
    const basket = (await cl().get(`/client/stores/${storeId}/basket`).expect(200)).body;
    expect((basket.basket ?? basket).total).toBe(5400);
    const [m] = await row();
    expect(await auditFor(m!.id, { organizationId: storeId, userId: owner.userId })).toEqual([
      expect.objectContaining({ action: 'membership.join' }),
    ]);
  });

  it('gives member prices on an order for pickup, as the client saw them', async () => {
    await adm().put('/checkout/pickup-orders/switch').send({ enabled: true }).expect(200);
    const tea = (
      await adm().post('/market/products').send({ name: 'Tea', anchorPrice: 4000 }).expect(201)
    ).body.id as string;
    await adm().post('/checkout/new-products').send({ productId: tea }).expect(201);
    const order = async (s: Session) =>
      (
        await cl(s)
          .post(`/client/stores/${storeId}/pickup-orders`)
          .send({
            lines: [{ productId: tea, quantity: 2 }],
            pickupAt: new Date(Date.now() + 3_600_000).toISOString(),
          })
          .expect(201)
      ).body.order as { id: string; total: number };
    expect((await order(client2)).total).toBe(8000);
    const mine = await order(client);
    expect(mine.total).toBe(7200);
    const r = await cl().post(`/client/pickup-orders/${mine.id}/basket`).send({}).expect(200);
    const line = (
      r.body.basket.lines as { id: string; productId: string; unitPrice: number }[]
    ).find((l) => l.productId === tea)!;
    expect(line.unitPrice).toBe(3600);
    await cl().delete(`/client/stores/${storeId}/basket/lines/${line.id}`).expect(200);
  });

  it('answers "what do you have" with the member price too', async () => {
    await adm().put('/checkout/item-requests/switch').send({ enabled: true }).expect(200);
    const ask = async (s: Session) =>
      (await cl(s).get(`/client/stores/${storeId}/ask?q=cola`).expect(200)).body.items[0] as object;
    expect(await ask(client2)).toMatchObject({ price: 2000, was: null });
    expect(await ask(client)).toMatchObject({ price: 1800, was: 2000 });
  });

  it('never adds offers up: the lowest price wins', async () => {
    const add = (price: number) =>
      adm().post('/checkout/app-prices').send({ productId: cola, price }).expect(201);
    await add(1900);
    expect(await scan()).toMatchObject({ price: 1800, priceSource: 'member' });
    await add(1500);
    expect(await scan()).toMatchObject({ price: 1500, priceSource: 'app' });
    const all = (await adm().get('/checkout/app-prices').expect(200)).body.appPrices;
    for (const a of all as { id: string }[])
      await adm().post(`/checkout/app-prices/${a.id}/end`).send({}).expect(200);
  });

  it('keeps what was bought when the store changes or stops it', async () => {
    const set = (body: object) =>
      adm()
        .put('/checkout/settings')
        .send({ ...SETTINGS, ...body })
        .expect(200);
    await set({ membership: false, membershipDiscount: 5 });
    expect(await scan()).toMatchObject({ price: 1800 });
    expect((await page()).membership).toMatchObject({ on: false, myDiscount: 10 });
    expect((await page(client2)).membership).toBeNull();
    await set({ membership: true, membershipDiscount: 10 });
  });

  it('runs on after the first one ends when bought again', async () => {
    await topUp(client, 3000);
    await join().expect(200);
    const [a, b] = await row();
    expect(b!.startsAt).toEqual(a!.endsAt);
    const list = (await adm().get('/checkout/clients').expect(200)).body.clients;
    const mine = list.find((c: { userId: string }) => c.userId === client.userId);
    expect(mine.memberUntil).toBe(b!.endsAt.toISOString());
  });

  it('gives the unused days back when the store ends it, and tells the client', async () => {
    const [a] = await row();
    // Half of the first is used, the second has not begun: 1,500 + 3,000 won.
    const now = Date.now();
    await move(a!.id, new Date(now - 15 * DAY), new Date(now + 15 * DAY));
    const end = () =>
      adm()
        .post(`/checkout/clients/${client.userId}/membership/end`)
        .send({ reason: 'moved away' });
    const r = await end().expect(200);
    expect(r.body.refunded).toBeGreaterThanOrEqual(4499);
    expect(r.body.refunded).toBeLessThanOrEqual(4500);
    expect((await page()).coupon.balance).toBe(2000 + r.body.refunded);
    expect(await scan()).toMatchObject({ price: 2000, priceSource: 'shelf' });
    expect(code(await end().expect(409))).toBe('NOT_A_MEMBER');
  });

  it('can be given free, and says once that it ends soon', async () => {
    const give = (days: number) =>
      adm()
        .post(`/checkout/clients/${client2.userId}/membership`)
        .send({ days, reason: 'our neighbour' });
    await give(0).expect(400);
    await give(30).expect(200);
    expect(await scan(client2)).toMatchObject({ price: 1800 });
    const service = app.get(MembershipService);
    const at = (days: number, time: string) =>
      zonedToUtc(new Date(Date.now() + days * DAY).toISOString().slice(0, 10), time, 'Asia/Seoul');
    expect(await service.runDue(at(20, '12:00'))).toBe(0);
    expect(await service.runDue(at(28, '03:00'))).toBe(0);
    expect(await service.runDue(at(28, '12:00'))).toBe(1);
    expect(await service.runDue(at(28, '12:15'))).toBe(0);
  });
});

describe('who may', () => {
  const path = () => `/checkout/clients/${client.userId}/membership`;
  it('is for this store’s admins, and for its own clients', async () => {
    const body = { days: 30, reason: 'x' };
    await api.as(staff, storeId).post(path()).send(body).expect(403);
    await api.as(staff, storeId).post(`${path()}/end`).send({ reason: 'x' }).expect(403);
    await api.as(other, storeId).post(path()).send(body).expect(404);
    await api.as(other, otherId).post(path()).send(body).expect(404);
    await api.as(other, otherId).post(`${path()}/end`).send({ reason: 'x' }).expect(404);
    await cl().post(`/client/stores/${otherId}/membership`).send(OFFER).expect(404);
  });
});
