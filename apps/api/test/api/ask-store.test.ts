/** Roadmap "Store AI for shoppers", base version: answers only from the store's own data. */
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
let rice: string;
let bulgur: string;
let dates: string;
let secret: string;
let uncounted: string;

const adm = () => api.as(owner, storeId);
const emp = () => api.as(staff, storeId);
const url = () => `/client/stores/${storeId}`;
const ask = (who: Session, q: string) => api.as(who).get(`${url()}/ask?q=${encodeURIComponent(q)}`);
const request = (who: Session, body: object) =>
  api.as(who).post(`${url()}/item-requests`).send(body);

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
const notices = (userId: string, type: string) =>
  asOwner({ organizationId: storeId, userId }, (tx) =>
    tx.notification.findMany({ where: { userId, type } }),
  );

/** A paid purchase of these products, as the pay flow leaves it. */
const paid = (userId: string, ids: string[]) =>
  asOwner({ organizationId: storeId, userId }, async (tx) => {
    const p = await tx.clientPurchase.create({
      data: { organizationId: storeId, userId, status: 'paid' },
    });
    for (const productId of ids)
      await tx.clientPurchaseLine.create({
        data: {
          organizationId: storeId,
          userId,
          purchaseId: p.id,
          productId,
          name: 'x',
          quantity: 1,
          unitPrice: 1000,
          priceSource: 'shelf',
        },
      });
  });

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
  const make = async (name: string, price: number, extra: object = {}) =>
    (
      await adm()
        .post('/market/products')
        .send({ name, anchorPrice: price, ...extra })
        .expect(201)
    ).body.id as string;
  rice = await make('Basmati rice 5 kg', 15000);
  bulgur = await make('Bulgur 1 kg', 4000);
  dates = await make('Medjool dates 1 kg', 18000);
  secret = await make('Secret rice 1 kg', 1000, { hidden: true });
  uncounted = await make('Halal sausages 500 g', 7000);
  await asOwner({ organizationId: storeId, userId: owner.userId }, async (tx) => {
    const type = await tx.productType.create({ data: { organizationId: storeId, name: 'Grains' } });
    await tx.product.updateMany({
      where: { id: { in: [rice, bulgur] } },
      data: { typeId: type.id },
    });
  });
  for (const productId of [rice, bulgur, dates])
    await adm()
      .post('/market/stock/receive')
      .send({ lines: [{ productId, quantity: 3 }] })
      .expect(200);
  const link = (await adm().post('/checkout/link').send({}).expect(201)).body.link;
  const token = link.token ?? String(link.url).split('/').pop();
  await api.as(client).post(`/client/join/${storeId}/${token}`).send({}).expect(200);
});
afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('asking the store', () => {
  it('is off until an admin turns it on', async () => {
    expect((await api.as(client).get(url()).expect(200)).body.ask).toBe(false);
    expect((await ask(client, 'rice').expect(409)).body.error.code).toBe('ASK_OFF');
    await request(client, { text: 'Rice' }).expect(409);
    await emp().put('/checkout/item-requests/switch').send({ enabled: true }).expect(403);
    await adm().put('/checkout/item-requests/switch').send({ enabled: 'yes' }).expect(400);
    await adm().put('/checkout/item-requests/switch').send({ enabled: true }).expect(200);
    expect((await api.as(client).get(url()).expect(200)).body.ask).toBe(true);
  });

  it('finds a product in the client’s own words, in stock first, and never says how many', async () => {
    for (const q of ['Do you have rice?', 'Есть ли у вас рис?', 'Guruch bormi?', '쌀 있어요?']) {
      const a = (await ask(client, q).expect(200)).body;
      expect(a.match, q).toBe('found');
      expect(a.items).toEqual([
        {
          productId: rice,
          name: 'Basmati rice 5 kg',
          imageUrl: null,
          price: 15000,
          was: null,
          shelf: null,
          availability: 'in_stock',
        },
      ]);
    }
    expect(JSON.stringify((await ask(client, 'rice')).body)).not.toContain(secret);
  });

  it('says when it does not know, and when a name is only close', async () => {
    expect((await ask(client, 'sausages').expect(200)).body.items[0]).toMatchObject({
      productId: uncounted,
      availability: 'ask_staff',
    });
    expect((await ask(client, 'jasmine rice').expect(200)).body).toMatchObject({
      match: 'close',
      items: [{ productId: rice }],
      together: [],
    });
    expect((await ask(client, 'shampoo').expect(200)).body).toEqual({
      match: 'none',
      more: 0,
      items: [],
      instead: [],
      together: [],
    });
  });

  it('suggests what is bought with it, from at least two purchases', async () => {
    await paid(client.userId, [rice, dates]);
    expect((await ask(client, 'rice').expect(200)).body.together).toEqual([]);
    await paid(client.userId, [rice, dates, bulgur]);
    expect(
      (await ask(client, 'rice').expect(200)).body.together.map(
        (p: { productId: string }) => p.productId,
      ),
    ).toEqual([dates]);
  });

  it('offers the same type instead when it is sold out', async () => {
    await adm()
      .post('/market/stock/count')
      .send({ lines: [{ productId: rice, counted: 0 }] })
      .expect(200);
    const a = (await ask(client, 'rice').expect(200)).body;
    expect(a.items[0]).toMatchObject({ productId: rice, availability: 'out' });
    expect(a.instead.map((p: { productId: string }) => p.productId)).toEqual([bulgur]);
  });

  it('says which shelf it is on, only while the store keeps its shelves', async () => {
    const shelf = async () => (await ask(client, 'dates').expect(200)).body.items[0].shelf;
    const set = (data: object) =>
      asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
        tx.organization.update({ where: { id: storeId }, data }),
      );
    await asOwner({ organizationId: storeId, userId: owner.userId }, (tx) =>
      tx.product.update({ where: { id: dates }, data: { shelf: 'A3' } }),
    );
    expect(await shelf()).toBeNull();
    await set({ shelvesOn: true });
    expect(await shelf()).toBe('A3');
    await set({ shelvesOn: false });
  });

  it('is only for this store’s clients', async () => {
    await ask(stranger, 'rice').expect(404);
    await ask(owner, 'rice').expect(403);
    await ask(client, '').expect(400);
    await ask(client, 'x'.repeat(121)).expect(400);
    await api.as(client).get(`/client/stores/${otherId}/ask?q=rice`).expect(404);
  });
});

describe('how shoppers reach the store (owner, 2027-01-01)', () => {
  const save = async (who: ReturnType<typeof adm>, contactTelegram: string | null) => {
    const { version } = (await adm().get('/market/profile').expect(200)).body;
    return who.patch('/market/profile').set('If-Match', String(version)).send({ contactTelegram });
  };
  const shown = async () => (await api.as(client).get(url()).expect(200)).body.store.telegram;

  it('takes a Telegram name as people paste it and shows it to clients and guests', async () => {
    expect(await shown()).toBeNull();
    for (const given of [
      '@halal_mart',
      'halal_mart',
      'https://t.me/halal_mart/',
      't.me/halal_mart',
    ]) {
      const r = await save(adm(), given);
      expect([r.status, r.body.contactTelegram]).toEqual([200, 'halal_mart']);
    }
    expect(await shown()).toBe('halal_mart');
    const guest = await api.http.get(`/api/v1/client/guest/stores/${storeId}`).expect(200);
    expect(guest.body.store.telegram).toBe('halal_mart');
    expect(
      (await auditFor(storeId, { organizationId: storeId, userId: owner.userId })).some(
        (a) =>
          (a.after as { contactTelegram?: string } | null)?.contactTelegram === 'halal_mart',
      ),
    ).toBe(true);
  });

  it('refuses what is not a name, and anyone but an admin', async () => {
    for (const bad of ['abc', 'has space', 'https://evil.example/x', 'a/b/c/d/e'])
      expect((await save(adm(), bad)).status, bad).toBe(400);
    expect((await save(emp(), 'someone_else')).status).toBe(403);
    expect((await save(adm(), null)).body.contactTelegram).toBeNull();
    expect(await shown()).toBeNull();
  });
});

describe('asking the store to bring something in', () => {
  let first: string;

  it('keeps one open request per thing, and at most ten', async () => {
    first = (await request(client, { text: 'Jasmine rice' }).expect(201)).body.request.id;
    const again = (await request(client, { text: 'jasmine  RICE' }).expect(201)).body.request;
    expect(again.id).toBe(first);
    const known = (await request(client, { text: 'that', productId: rice }).expect(201)).body;
    expect(known.request.text).toBe('Basmati rice 5 kg');
    await request(client, { text: 'x', productId: secret }).expect(400);
    await request(client, { text: 'that one', productId: secret }).expect(404);
    for (let i = 0; i < 8; i++) await request(client, { text: `Thing ${i}` }).expect(201);
    expect((await request(client, { text: 'One more' }).expect(409)).body.error.code).toBe(
      'TOO_MANY_OPEN',
    );
    await request(stranger, { text: 'Jasmine rice' }).expect(404);
    expect(
      (await api.as(client).get(`${url()}/item-requests`).expect(200)).body.requests,
    ).toHaveLength(10);
    expect(
      (await auditFor(first, { organizationId: storeId, userId: owner.userId }))[0],
    ).toMatchObject({ action: 'item_request.create' });
  });

  it('shows staff one line for the same thing, the most wanted first', async () => {
    const link = (await adm().get('/checkout/link').expect(200)).body.link;
    const token = link.token ?? String(link.url).split('/').pop();
    await api.as(stranger).post(`/client/join/${storeId}/${token}`).send({}).expect(200);
    await request(stranger, { text: 'Jasmine rice' }).expect(201);
    const l = (await emp().get('/checkout/item-requests').expect(200)).body;
    expect(l.enabled).toBe(true);
    expect(l.items[0]).toMatchObject({ text: 'Jasmine rice', clients: 2, status: 'open' });
    expect(l.items[0].ids).toHaveLength(2);
    expect((await emp().get('/checkout/summary').expect(200)).body.itemRequests).toBe(11);
  });

  it('tells every client once when it arrives', async () => {
    const { ids } = (await emp().get('/checkout/item-requests').expect(200)).body.items[0];
    const answer = (body: object) => emp().post('/checkout/item-requests/answer').send(body);
    await answer({ ids: [], status: 'arrived' }).expect(400);
    await api
      .as(other, otherId)
      .post('/checkout/item-requests/answer')
      .send({ ids, status: 'arrived' })
      .expect(404);
    expect((await answer({ ids, status: 'arrived', note: 'On shelf 2' }).expect(200)).body).toEqual(
      {
        answered: 2,
      },
    );
    expect((await answer({ ids, status: 'declined' }).expect(409)).body.error.code).toBe(
      'ALREADY_ANSWERED',
    );
    for (const u of [client, stranger]) {
      const n = await notices(u.userId, 'client.item_request');
      expect(n).toHaveLength(1);
      expect(n[0]!.payload).toMatchObject({ status: 'arrived', text: 'Jasmine rice' });
    }
    const done = (await emp().get('/checkout/item-requests?filter=done').expect(200)).body.items;
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ clients: 2, status: 'arrived', note: 'On shelf 2' });
    expect(
      (await auditFor(first, { organizationId: storeId, userId: owner.userId })).map(
        (a) => a.action,
      ),
    ).toContain('item_request.arrived');
    // The other store sees none of it.
    expect(
      (await api.as(other, otherId).get('/checkout/item-requests').expect(200)).body.items,
    ).toEqual([]);
  });
});
