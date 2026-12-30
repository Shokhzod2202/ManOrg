/**
 * Decided 2026-12-29 (owner, issue 167): a store and the supplier that looks after one of its
 * Manual suppliers write to each other, without being connected.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let admin: Session;
let seller: Session;
let stranger: Session;
let storeId: string;
let sellerId: string;
let strangerId: string;
let supplierId: string;
let accessId: string;
const store = () => api.as(admin, storeId);
const supplier = () => api.as(seller, sellerId);
const chat = (partner: string) => `/market/partners/${partner}/messages`;
const chats = async (as: ReturnType<typeof store>) =>
  (await as.get('/market/chats').expect(200)).body.items;
const told = async (who: Session, orgId: string) =>
  (
    await asOwner({ organizationId: orgId, userId: who.userId }, (tx) =>
      tx.notification.findMany({ where: { userId: who.userId, type: 'chat.message' } }),
    )
  ).map((n) => n.payload as Record<string, unknown>);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  admin = await api.register('Store Admin');
  storeId = await api.createOrganization(admin, 'Corner Halal', 'contractor');
  seller = await api.register('Seller Admin');
  sellerId = await api.createOrganization(seller, 'Global Service', 'distributor');
  stranger = await api.register('Other Admin');
  strangerId = await api.createOrganization(stranger, 'Other Trade', 'distributor');
  await asOwner({ organizationId: sellerId, userId: seller.userId }, (tx) =>
    tx.organization.update({ where: { id: sellerId }, data: { directoryListed: true } }),
  );
  supplierId = (await store().post('/market/custom-suppliers').send({ name: 'Global' }).expect(201))
    .body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

it('starts when the supplier accepts, not when it is asked', async () => {
  await store().post(chat(sellerId)).send({ body: 'Hello' }).expect(404);
  accessId = (
    await store()
      .post(`/market/custom-suppliers/${supplierId}/access`)
      .send({ organizationId: sellerId })
      .expect(201)
  ).body.access.id;
  await store().post(chat(sellerId)).send({ body: 'Hello' }).expect(404);
  await supplier().get(chat(storeId)).expect(404);
  expect(await chats(store())).toEqual([]);
  await supplier()
    .post(`/market/shared-lists/${accessId}/decide`)
    .send({ accept: true })
    .expect(200);
  expect(await chats(store())).toEqual([
    {
      partnerId: sellerId,
      partnerName: 'Global Service',
      unread: 0,
      manualSupplierId: supplierId,
      sharedListId: null,
      last: null,
    },
  ]);
});

it('goes both ways, and each side opens it on its own page', async () => {
  await store().post(chat(sellerId)).send({ body: 'Is the rice in?' }).expect(201);
  expect(await chats(supplier())).toMatchObject([
    {
      partnerId: storeId,
      partnerName: 'Corner Halal',
      unread: 1,
      manualSupplierId: null,
      sharedListId: accessId,
      last: { body: 'Is the rice in?', mine: false },
    },
  ]);
  expect(await told(seller, sellerId)).toMatchObject([
    { partnerId: storeId, partnerName: 'Corner Halal', accessId },
  ]);
  await supplier()
    .post(`${chat(storeId)}/read`)
    .expect((r) => expect(r.status).toBeLessThan(300));
  await supplier().post(chat(storeId)).send({ body: 'Tomorrow.' }).expect(201);
  const page = (await store().get(chat(sellerId)).expect(200)).body;
  expect(page.items.map((m: { body: string; mine: boolean }) => [m.body, m.mine])).toEqual([
    ['Is the rice in?', true],
    ['Tomorrow.', false],
  ]);
  expect(await told(admin, storeId)).toMatchObject([{ customSupplierId: supplierId }]);
});

it('is between those two only, and connects nothing else', async () => {
  const other = api.as(stranger, strangerId);
  await other.get(chat(storeId)).expect(404);
  await other.post(chat(storeId)).send({ body: 'Hi' }).expect(404);
  expect(await chats(other)).toEqual([]);
  // The documents and business details partners share stay behind a connection.
  await store().get(`/market/partners/${sellerId}/shared`).expect(404);
  await supplier().get(`/market/partners/${storeId}/shared`).expect(404);
  const links = await asOwner({ organizationId: storeId, userId: admin.userId }, (tx) =>
    tx.contractorLink.count(),
  );
  expect(links).toBe(0);
});

it('stops when the access ends, and is all there when it comes back', async () => {
  await store().post(`/market/custom-suppliers/${supplierId}/access/end`).expect(200);
  await store().get(chat(sellerId)).expect(404);
  expect(await chats(supplier())).toEqual([]);
  const again = await store()
    .post(`/market/custom-suppliers/${supplierId}/access`)
    .send({ organizationId: sellerId })
    .expect(201);
  await supplier()
    .post(`/market/shared-lists/${again.body.access.id}/decide`)
    .send({ accept: true })
    .expect(200);
  expect((await store().get(chat(sellerId)).expect(200)).body.items).toHaveLength(2);
});
