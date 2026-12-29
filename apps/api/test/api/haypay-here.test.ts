import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-16 (owner): HayPay's map shows every store, joined or not. Tapping Scan sends
 * the phone's location; inside a store that uses HayPay the client is connected automatically and
 * may scan. Decided 2026-12-21 (owner): "inside" is within the store's own radius of its pin, 40 m
 * unless the store's admin changed it (20 to 500 m). A store that does not use HayPay yet is only named.
 * Scanning outside the store is refused unless the store's admin allows it (off by default).
 */
let app: INestApplication;
let api: Api;
let owner: Session;
let shopper: Session;
let other: Session;
let martId: string; // uses HayPay, at MART
let cornerId: string; // does not use HayPay yet, 300 m away
let farId: string; // uses HayPay, in Busan
let noPinId: string; // uses HayPay, no location saved
let wholesaleId: string; // a distributor with a location: never on the client map
const MART = { latitude: 37.4563, longitude: 126.7052 };
const CORNER = { latitude: 37.4563 + 0.0027, longitude: 126.7052 };
const FAR = { latitude: 35.1796, longitude: 129.0756 };
const near = (m: number) => ({ latitude: MART.latitude + m / 111_000, longitude: MART.longitude });

const adm = (org: string) => api.as(owner, org);
const as = (s: Session) => ({
  get: (url: string) =>
    api.http.get(`/api/v1${url}`).set('Authorization', `Bearer ${s.accessToken}`),
  post: (url: string) =>
    api.http.post(`/api/v1${url}`).set('Authorization', `Bearer ${s.accessToken}`),
});

async function client(name: string, email: string, phone: string): Promise<Session> {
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

async function place(org: string, at: { latitude: number; longitude: number }) {
  const read = await adm(org).get('/organization/location').expect(200);
  await adm(org)
    .put('/organization/location')
    .set('If-Match', String(read.body.version))
    .send(at)
    .expect(200);
}

async function haypay(org: string) {
  await adm(org).post('/checkout/link').expect(201);
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Store Owner');
  martId = await api.createOrganization(owner, 'Shohona Halal Mart', 'contractor');
  cornerId = await api.createOrganization(owner, 'Corner Shop', 'contractor');
  farId = await api.createOrganization(owner, 'Busan Mart', 'contractor');
  noPinId = await api.createOrganization(owner, 'Hidden Mart', 'contractor');
  wholesaleId = await api.createOrganization(owner, 'Wholesale', 'distributor');
  await place(martId, MART);
  await place(cornerId, CORNER);
  await place(farId, FAR);
  await place(wholesaleId, near(10));
  for (const id of [martId, farId, noPinId]) await haypay(id);
  await adm(martId)
    .put('/checkout/settings')
    .send({
      bankName: 'KB국민은행',
      accountNumber: '123456-01-234567',
      accountHolder: 'Shohona',
      autoApproveTransfers: false,
    })
    .expect(200);
  await adm(martId)
    .post('/market/products')
    .send({ name: 'Cola', anchorPrice: 2000, barcodes: [{ barcode: '8801234567893' }] })
    .expect(201);
  shopper = await client('Map Shopper', 'here.shopper@client.test', '010-1111-2222');
  other = await client('Other Shopper', 'here.other@client.test', '010-3333-4444');
});

afterAll(async () => {
  await app?.close();
  await disconnectDatabases();
});

describe('HayPay map: every store', () => {
  it('lists every store with a pin, joined or not, and which use HayPay', async () => {
    const res = await as(shopper).get('/client/map').expect(200);
    const stores = res.body.stores as { id: string; usesHayPay: boolean; joined: boolean }[];
    expect(stores.map((s) => s.id).sort()).toEqual([martId, cornerId, farId].sort());
    expect(stores.find((s) => s.id === martId)).toMatchObject({
      name: 'Shohona Halal Mart',
      latitude: MART.latitude,
      longitude: MART.longitude,
      usesHayPay: true,
      joined: false,
    });
    expect(stores.find((s) => s.id === cornerId)).toMatchObject({ usesHayPay: false });
  });

  it('is for client accounts only', async () => {
    await api.http.get('/api/v1/client/map').expect(401);
    await api.as(owner).get('/client/map').expect(403);
  });
});

describe('Scan: the store you are in', () => {
  it('finds nothing far from every store', async () => {
    const res = await as(shopper).post('/client/here').send(near(-150)).expect(200);
    expect(res.body).toEqual({ store: null });
  });

  it('names a store that does not use HayPay yet, and connects nothing', async () => {
    const res = await as(shopper).post('/client/here').send(CORNER).expect(200);
    expect(res.body).toMatchObject({
      store: { id: cornerId, name: 'Corner Shop' },
      usesHayPay: false,
      newlyJoined: false,
    });
    const mine = (await as(shopper).get('/client/stores').expect(200)).body.stores;
    expect(mine).toEqual([]);
  });

  it('refuses scanning before the client is found inside', async () => {
    await as(shopper).get(`/client/stores/${martId}/scan-catalog`).expect(404);
  });

  it('connects the client inside a HayPay store automatically, with an audit row', async () => {
    const res = await as(shopper).post('/client/here').send(near(30)).expect(200);
    expect(res.body).toMatchObject({
      store: { id: martId, name: 'Shohona Halal Mart' },
      usesHayPay: true,
      newlyJoined: true,
      scanAnywhere: false,
    });
    const mine = (await as(shopper).get('/client/stores').expect(200)).body.stores;
    expect(mine.map((s: { id: string }) => s.id)).toEqual([martId]);
    const row = await asOwner({ organizationId: martId, userId: owner.userId }, (tx) =>
      tx.storeClient.findFirstOrThrow({ where: { organizationId: martId } }),
    );
    const audit = (await auditFor(row.id, { organizationId: martId, userId: owner.userId })).filter(
      (a) => a.action === 'store_client.join',
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.after).toMatchObject({ source: 'location', meters: 30 });
    const again = await as(shopper).post('/client/here').send(MART).expect(200);
    expect(again.body.newlyJoined).toBe(false);
  });

  it('lets the client scan once found inside', async () => {
    const page = await as(shopper).get(`/client/stores/${martId}`).expect(200);
    expect(page.body.canScan).toBe(true);
    await as(shopper).get(`/client/stores/${martId}/scan-catalog`).expect(200);
    await as(shopper).get(`/client/stores/${martId}/barcodes/8801234567893`).expect(200);
    await as(shopper)
      .post(`/client/stores/${martId}/basket/lines`)
      .send({ code: '8801234567893' })
      .expect(201);
  });

  it('refuses scanning when the visit is old, unless the store allows scanning anywhere', async () => {
    await asOwner({ organizationId: martId, userId: owner.userId }, (tx) =>
      tx.storeClient.updateMany({
        where: { organizationId: martId },
        data: { hereAt: new Date(Date.now() - 3 * 3_600_000) },
      }),
    );
    const refused = await as(shopper).get(`/client/stores/${martId}/scan-catalog`).expect(403);
    expect(refused.body.error.code).toBe('SCAN_IN_STORE');
    // Issue 146: the store's page says so first, so the phone need not ask and be refused.
    const page = await as(shopper).get(`/client/stores/${martId}`).expect(200);
    expect(page.body.canScan).toBe(false);
    await as(shopper)
      .post(`/client/stores/${martId}/basket/lines`)
      .send({ code: '8801234567893' })
      .expect(403);

    const before = (await adm(martId).get('/checkout/settings').expect(200)).body.settings;
    expect(before.scanAnywhere).toBe(false);
    const saved = await adm(martId)
      .put('/checkout/settings')
      .send({
        bankName: before.bankName,
        accountNumber: before.accountNumber,
        accountHolder: before.accountHolder,
        autoApproveTransfers: before.autoApproveTransfers,
        scanAnywhere: true,
      })
      .expect(200);
    expect(saved.body.settings.scanAnywhere).toBe(true);
    await as(shopper).get(`/client/stores/${martId}/scan-catalog`).expect(200);
    const open = await as(shopper).get(`/client/stores/${martId}`).expect(200);
    expect(open.body.canScan).toBe(true);
    const here = await as(shopper).post('/client/here').send(MART).expect(200);
    expect(here.body.scanAnywhere).toBe(true);
  });

  it('tells the store admin when the store has no saved place (issue 146)', async () => {
    const mart = await adm(martId).get('/checkout/settings').expect(200);
    expect(mart.body.settings.located).toBe(true);
    const hidden = await adm(noPinId).get('/checkout/settings').expect(200);
    expect(hidden.body.settings.located).toBe(false);
    const saved = await adm(noPinId)
      .put('/checkout/settings')
      .send({
        bankName: 'KB국민은행',
        accountNumber: '123456-01-234567',
        accountHolder: 'Hidden',
        autoApproveTransfers: false,
      })
      .expect(200);
    expect(saved.body.settings.located).toBe(false);
  });

  it('only a store admin changes the switch, and it is audited', async () => {
    const row = await asOwner({ organizationId: martId, userId: owner.userId }, (tx) =>
      tx.checkoutSettings.findUniqueOrThrow({ where: { organizationId: martId } }),
    );
    const audit = await auditFor(row.id, { organizationId: martId, userId: owner.userId });
    expect(audit.at(-1)).toMatchObject({ action: 'checkout_settings.update' });
    expect(audit.at(-1)!.after).toMatchObject({ scanAnywhere: true });
    const clerk = await api.hireEmployee(martId, owner, 'Mart Clerk');
    await api.as(clerk, martId).put('/checkout/settings').send({ scanAnywhere: false }).expect(403);
  });

  it('keeps clients apart: another client is not connected by someone else’s visit', async () => {
    const theirs = (await as(other).get('/client/stores').expect(200)).body.stores;
    expect(theirs).toEqual([]);
    await as(other).get(`/client/stores/${martId}/scan-catalog`).expect(404);
  });

  it('validates the location', async () => {
    for (const body of [
      {},
      { latitude: 91, longitude: 0 },
      { latitude: 0, longitude: 181 },
      { latitude: '37.4', longitude: 126.7 },
      { ...MART, extra: 1 },
    ])
      await as(shopper).post('/client/here').send(body).expect(400);
    await api.http.post('/api/v1/client/here').send(MART).expect(401);
    await api.as(owner).post('/client/here').send(MART).expect(403);
  });
});

describe('the store’s own radius (decided 2026-12-21, owner)', () => {
  let visitor: Session;
  beforeAll(async () => {
    visitor = await client('Radius Visitor', 'here.radius@client.test', '010-5555-6666');
  });

  const settingsOf = async () =>
    (await adm(martId).get('/checkout/settings').expect(200)).body.settings as {
      bankName: string;
      accountNumber: string;
      accountHolder: string;
      autoApproveTransfers: boolean;
      joinRadiusM: number;
    };
  const save = async (joinRadiusM: unknown, as = owner, status = 200) => {
    const s = await settingsOf();
    return await api
      .as(as, martId)
      .put('/checkout/settings')
      .send({
        bankName: s.bankName,
        accountNumber: s.accountNumber,
        accountHolder: s.accountHolder,
        autoApproveTransfers: s.autoApproveTransfers,
        joinRadiusM,
      })
      .expect(status);
  };

  it('is 40 m by default: 35 m away connects, 45 m away does not', async () => {
    expect((await settingsOf()).joinRadiusM).toBe(40);
    const outside = await as(visitor).post('/client/here').send(near(45)).expect(200);
    expect(outside.body).toEqual({ store: null });
    expect((await as(visitor).get('/client/stores').expect(200)).body.stores).toEqual([]);
    const inside = await as(visitor).post('/client/here').send(near(-35)).expect(200);
    expect(inside.body).toMatchObject({ store: { id: martId }, newlyJoined: true });
  });

  it('the store admin can widen it, audited, and it applies at once', async () => {
    const other2 = await client('Wide Visitor', 'here.wide@client.test', '010-7777-8888');
    expect((await as(other2).post('/client/here').send(near(90)).expect(200)).body).toEqual({
      store: null,
    });
    const saved = await save(100);
    expect(saved.body.settings.joinRadiusM).toBe(100);
    const row = await asOwner({ organizationId: martId, userId: owner.userId }, (tx) =>
      tx.checkoutSettings.findUniqueOrThrow({ where: { organizationId: martId } }),
    );
    const audit = await auditFor(row.id, { organizationId: martId, userId: owner.userId });
    expect(audit.at(-1)!.before).toMatchObject({ joinRadiusM: 40 });
    expect(audit.at(-1)!.after).toMatchObject({ joinRadiusM: 100 });
    const res = await as(other2).post('/client/here').send(near(90)).expect(200);
    expect(res.body).toMatchObject({ store: { id: martId }, newlyJoined: true });
  });

  it('keeps the radius when left out, and checks it', async () => {
    const s = await settingsOf();
    await adm(martId)
      .put('/checkout/settings')
      .send({
        bankName: s.bankName,
        accountNumber: s.accountNumber,
        accountHolder: s.accountHolder,
        autoApproveTransfers: s.autoApproveTransfers,
      })
      .expect(200);
    expect((await settingsOf()).joinRadiusM).toBe(100);
    for (const bad of [19, 501, 40.5, '40', null]) await save(bad, owner, 400);
    expect((await settingsOf()).joinRadiusM).toBe(100);
    await save(40);
  });

  it('only a store admin changes it', async () => {
    const clerk = await api.hireEmployee(martId, owner, 'Radius Clerk');
    await save(200, clerk, 403);
    expect((await settingsOf()).joinRadiusM).toBe(40);
  });
});
