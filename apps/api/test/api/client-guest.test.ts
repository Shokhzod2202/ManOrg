/**
 * Decided 2026-12-15 (owner, docs/decisions/2026-12-15-guest-public-store.md): anyone can look at a
 * store that takes clients and scan prices without an account. Read-only, no personal data,
 * rate-limited; an unknown barcode from a guest is kept without a person and marked as a guest's.
 */
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCANS_PER_HOUR } from '../../src/checkout/unregistered-scans.service';
import { Api, createTestApp, PNG, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

let app: INestApplication;
let api: Api;
let owner: Session;
let storeId: string;
let closedId: string;
let bakeryId: string;
let cola: string;
let samsa: string;

const adm = (org = storeId) => api.as(owner, org);
const guest = (path: string, ip = '198.51.100.1') =>
  api.http.get(`/api/v1/client/guest/stores/${path}`).set('X-Forwarded-For', ip);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
const report = (code: string, ip = '198.51.100.1', store = storeId) =>
  api.http
    .post(`/api/v1/client/guest/stores/${store}/unregistered-scans`)
    .set('X-Forwarded-For', ip)
    .field('code', code)
    .field('source', 'camera')
    .field('format', 'ean_13')
    .attach('photo', JPEG, 'scan.jpg');
const reports = async () =>
  (await adm().get('/checkout/unregistered-scans?status=open').expect(200)).body.reports as {
    code: string;
    scanCount: number;
    photos: string[];
    lastShopper: unknown;
    read: { guest?: boolean; source: string };
  }[];

async function product(name: string, price: number, barcode?: string, picture = false) {
  let imageKey: string | undefined;
  if (picture) {
    imageKey = (await adm().post('/market/product-images').attach('file', PNG, 'p.png').expect(201))
      .body.imageKey;
  }
  const res = await adm()
    .post('/market/products')
    .send({
      name,
      anchorPrice: price,
      ...(barcode ? { barcodes: [{ barcode }] } : {}),
      ...(imageKey ? { imageKey } : {}),
    })
    .expect(201);
  return res.body.id as string;
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  owner = await api.register('Guest Store Owner');
  storeId = await api.createOrganization(owner, 'Open Mart', 'contractor');
  closedId = await api.createOrganization(owner, 'Members Mart', 'contractor');
  bakeryId = await api.createOrganization(owner, 'Bakery');
  cola = await product('Cola', 2000, '8801234567893');
  samsa = await product('Samsa', 3000, undefined, true);
  await adm()
    .put('/checkout/settings')
    .send({
      bankName: 'KB국민은행',
      accountNumber: '123456-01-234567',
      accountHolder: 'Open Mart',
      autoApproveTransfers: false,
      // These tests scan from anywhere; the in-store rule has its own tests (decided 2026-12-16).
      scanAnywhere: true,
    })
    .expect(200);
  await adm()
    .put('/checkout/menu')
    .send({ productIds: [samsa] })
    .expect(200);
  await adm().post('/checkout/link').expect(201);
  await adm().put(`/market/products/${cola}/sale`).send({ salePrice: 1500 }).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('guest mode: public store read', () => {
  it('shows the store page without an account, with no personal or bank data', async () => {
    const page = (await guest(storeId).expect(200)).body;
    expect(page.store).toMatchObject({ id: storeId, name: 'Open Mart' });
    expect(page.menu.map((m: { productId: string }) => m.productId)).toEqual([samsa]);
    expect(page.bank).toBeNull();
    expect(JSON.stringify(page)).not.toContain('123456-01-234567');
  });

  it('gives the scan catalog with client prices, sales included', async () => {
    const cat = (await guest(`${storeId}/scan-catalog`).expect(200)).body;
    const item = cat.items.find((i: { productId: string }) => i.productId === cola);
    expect(item).toMatchObject({
      price: 1500,
      barcodes: [{ code: '8801234567893', unitsPerScan: 1 }],
    });
    expect(cat.reportUnknown).toBe(true);
    const hit = (await guest(`${storeId}/barcodes/8801234567893`).expect(200)).body;
    expect(hit).toMatchObject({ productId: cola, price: 1500, priceSource: 'sale', priced: true });
  });

  it('refuses a store that takes no clients, a bakery, an unknown id and a bad id', async () => {
    await guest(closedId).expect(404);
    await guest(`${closedId}/scan-catalog`).expect(404);
    await guest(bakeryId).expect(404);
    await guest('00000000-0000-4000-8000-000000000001').expect(404);
    await guest('not-a-store').expect(400);
  });

  it('closes when the store revokes its join link', async () => {
    await adm(closedId).post('/checkout/link').expect(201);
    await guest(closedId).expect(200);
    await adm(closedId).post('/checkout/link/revoke').expect(200);
    await guest(closedId).expect(404);
  });

  it('has no basket and no member routes without a sign-in', async () => {
    await api.http
      .post(`/api/v1/client/guest/stores/${storeId}/basket/lines`)
      .send({ code: '8801234567893' })
      .expect(404);
    await api.http.get(`/api/v1/client/stores/${storeId}`).expect(401);
  });
});

describe('HayPay Stores map: store locations', () => {
  const place = async (org: string, latitude: number, longitude: number) => {
    const read = await adm(org).get('/organization/location').expect(200);
    await adm(org)
      .put('/organization/location')
      .set('If-Match', String(read.body.version))
      .send({ latitude, longitude })
      .expect(200);
  };

  it('gives null until the store saves its location, then the saved place', async () => {
    expect((await guest(storeId).expect(200)).body.store).toMatchObject({
      latitude: null,
      longitude: null,
    });
    await place(storeId, 37.4563, 126.7052);
    expect((await guest(storeId).expect(200)).body.store).toMatchObject({
      latitude: 37.4563,
      longitude: 126.7052,
    });
  });

  it('lists the client’s own stores with their places, and no other store', async () => {
    await place(closedId, 35.1796, 129.0756);
    const signed = await api.http
      .post('/api/v1/client/auth/sign-up')
      .send({
        name: 'Map Shopper',
        email: 'map.shopper@client.test',
        password: 'Password123!',
        phone: '010-4545-6767',
      })
      .expect(201);
    const shopper: Session = {
      userId: signed.body.user.id,
      email: 'map.shopper@client.test',
      name: 'Map Shopper',
      accessToken: signed.body.tokens.accessToken,
      refreshToken: signed.body.tokens.refreshToken,
    };
    const link = (await adm().post('/checkout/link').expect(201)).body.link.token as string;
    await api.as(shopper).post(`/client/join/${storeId}/${link}`).send({}).expect(200);
    const { stores } = (await api.as(shopper).get('/client/stores').expect(200)).body;
    expect(stores).toEqual([
      expect.objectContaining({ id: storeId, latitude: 37.4563, longitude: 126.7052 }),
    ]);
    const page = (await api.as(shopper).get(`/client/stores/${storeId}`).expect(200)).body;
    expect(page.store).toMatchObject({ latitude: 37.4563, longitude: 126.7052 });
    await api.as(shopper).get(`/client/stores/${closedId}`).expect(404);
  });
});

describe('guest mode: unknown barcodes', () => {
  it('keeps a guest report without a person, marked as a guest’s', async () => {
    await report('8807000000991').expect(202);
    const r = (await reports()).find((x) => x.code === '8807000000991')!;
    expect(r).toMatchObject({ scanCount: 1, lastShopper: null, read: { guest: true } });
    expect(r.photos).toHaveLength(1);
    // A barcode the store has is not kept; a closed store is not found.
    await report('8801234567893').expect(202);
    expect((await reports()).some((x) => x.code === '8801234567893')).toBe(false);
    await report('8807000000992', '198.51.100.1', closedId).expect(404);
    await api.http
      .post(`/api/v1/client/guest/stores/${storeId}/unregistered-scans`)
      .field('code', 'x')
      .field('source', 'somewhere')
      .expect(400);
  });

  it('all guests share one hourly cap per store', async () => {
    for (let i = 0; i <= SCANS_PER_HOUR; i++)
      await report(`GUEST-${i}`, `203.0.113.${i + 1}`).expect(202);
    const kept = (await reports()).filter((x) => x.code.startsWith('GUEST-'));
    // The first report of the earlier test counts toward the same hour.
    expect(kept.length).toBeLessThanOrEqual(SCANS_PER_HOUR);
    expect(kept.length).toBeGreaterThan(0);
  });
});

describe('guest mode: rate limit', () => {
  it('answers 429 when one address reads too often', async () => {
    const http = request(app.getHttpServer());
    const get = () =>
      http
        .get(`/api/v1/client/guest/stores/${storeId}/scan-catalog`)
        .set('X-Forwarded-For', '192.0.2.77');
    for (let i = 0; i < 120; i++) await get().expect(200);
    const res = await get().expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    // Another address is not affected.
    await guest(`${storeId}/scan-catalog`, '192.0.2.78').expect(200);
  });

  it('answers 429 when one address sends too many reports', async () => {
    for (let i = 0; i < 30; i++) await report(`BURST-${i}`, '192.0.2.90').expect(202);
    await report('BURST-x', '192.0.2.90').expect(429);
  });
});
