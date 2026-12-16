import { type INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-16 (owner): the workplace place comes from the business address (Kakao address
 * search), not typed coordinates. Kakao is replaced by a stub here; the key never leaves the
 * server and is sent only in the Authorization header.
 */
let app: INestApplication;
let api: Api;
let storeAdmin: Session;
let otherAdmin: Session;
let worker: Session;
let storeId: string;
let otherId: string;

const ADDRESS = '인천광역시 미추홀구 인하로 99';
const realFetch = globalThis.fetch;
const calls: { url: string; auth: string | null }[] = [];

/** Kakao answers with the given documents (x is longitude, y latitude), or the given status. */
function kakao(documents: { x: string; y: string }[] | number) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (!url.startsWith('https://dapi.kakao.com')) return realFetch(input, init);
    calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
    if (typeof documents === 'number') return new Response('{}', { status: documents });
    return Response.json({ documents });
  });
}

const adm = () => api.as(storeAdmin, storeId);
const version = async () => (await adm().get('/organization/location').expect(200)).body.version;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp({ KAKAO_REST_API_KEY: 'test-kakao-key' });
  api = new Api(app);
  storeAdmin = await api.register('Place Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(storeAdmin, 'Shohona Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  worker = await api.hireEmployee(storeId, storeAdmin, 'Place Worker');
});

afterEach(() => {
  vi.restoreAllMocks();
  calls.length = 0;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('workplace place from the business address', () => {
  it('looks the address up, saves both, and audits it', async () => {
    kakao([{ x: '126.6617183', y: '37.4550968' }]);
    const res = await adm()
      .put('/organization/location')
      .set('If-Match', String(await version()))
      .send({ address: `  ${ADDRESS} ` })
      .expect(200);
    expect(res.body).toMatchObject({
      address: ADDRESS,
      latitude: 37.455097,
      longitude: 126.661718,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.auth).toBe('KakaoAK test-kakao-key');
    expect(decodeURIComponent(calls[0]!.url)).toContain(ADDRESS);
    // The same field as Business details.
    const profile = await adm().get('/market/profile').expect(200);
    expect(profile.body.address).toBe(ADDRESS);
    const audit = await auditFor(storeId, { organizationId: storeId, userId: storeAdmin.userId });
    expect(audit.find((a) => a.action === 'organization.location')).toMatchObject({
      after: expect.objectContaining({ address: ADDRESS, latitude: 37.455097 }),
    });
  });

  it('refuses an address that is not on the map and changes nothing', async () => {
    kakao([]);
    const res = await adm()
      .put('/organization/location')
      .set('If-Match', String(await version()))
      .send({ address: 'nowhere 0' })
      .expect(400);
    expect(res.body.error.fields).toHaveProperty('address');
    const read = await adm().get('/organization/location').expect(200);
    expect(read.body).toMatchObject({ address: ADDRESS, latitude: 37.455097 });
  });

  it('says when the lookup is not available (no key, or Kakao fails)', async () => {
    kakao(500);
    const down = await adm()
      .put('/organization/location')
      .set('If-Match', String(await version()))
      .send({ address: ADDRESS })
      .expect(503);
    expect(down.body.error.code).toBe('ADDRESS_LOOKUP_UNAVAILABLE');
    vi.restoreAllMocks();
    kakao([{ x: '127', y: '37' }]);
    calls.length = 0;
    const noKey = await createTestApp({ KAKAO_REST_API_KEY: '' });
    try {
      const api2 = new Api(noKey);
      const v = (await api2.as(storeAdmin, storeId).get('/organization/location').expect(200)).body
        .version;
      const off = await api2
        .as(storeAdmin, storeId)
        .put('/organization/location')
        .set('If-Match', String(v))
        .send({ address: ADDRESS })
        .expect(503);
      expect(off.body.error.code).toBe('ADDRESS_LOOKUP_UNAVAILABLE');
      expect(calls).toHaveLength(0);
    } finally {
      await noKey.close();
    }
  });

  it('keeps the device-location button: coordinates with an address skip the lookup', async () => {
    kakao([{ x: '1', y: '1' }]);
    const res = await adm()
      .put('/organization/location')
      .set('If-Match', String(await version()))
      .send({ address: ADDRESS, latitude: 37.4551, longitude: 126.6618 })
      .expect(200);
    expect(res.body).toMatchObject({ latitude: 37.4551, longitude: 126.6618 });
    expect(calls).toHaveLength(0);
  });

  it('moves the place when Business details get a new address', async () => {
    kakao([{ x: '126.978', y: '37.5665' }]);
    const p = await adm().get('/market/profile').expect(200);
    await adm()
      .patch('/market/profile')
      .set('If-Match', String(p.body.version))
      .send({ address: '서울특별시 중구 세종대로 110' })
      .expect(200);
    const read = await adm().get('/organization/location').expect(200);
    expect(read.body).toMatchObject({
      address: '서울특별시 중구 세종대로 110',
      latitude: 37.5665,
      longitude: 126.978,
    });
    const audit = await auditFor(storeId, { organizationId: storeId, userId: storeAdmin.userId });
    expect(audit.find((a) => a.action === 'organization.profile')).toMatchObject({
      before: expect.objectContaining({ latitude: 37.4551 }),
      after: expect.objectContaining({ latitude: 37.5665 }),
    });
  });

  it('still saves a Business details address it cannot place, keeping the old place', async () => {
    kakao([]);
    const p = await adm().get('/market/profile').expect(200);
    await adm()
      .patch('/market/profile')
      .set('If-Match', String(p.body.version))
      .send({ address: 'unknown road 1' })
      .expect(200);
    const read = await adm().get('/organization/location').expect(200);
    expect(read.body).toMatchObject({ address: 'unknown road 1', latitude: 37.5665 });
  });

  it('lets only admins change it, validates the address, and keeps organizations apart', async () => {
    kakao([{ x: '127', y: '37' }]);
    const v = await version();
    await api
      .as(worker, storeId)
      .put('/organization/location')
      .set('If-Match', String(v))
      .send({ address: ADDRESS })
      .expect(403);
    await adm()
      .put('/organization/location')
      .set('If-Match', String(v))
      .send({ address: '   ' })
      .expect(400);
    await adm()
      .put('/organization/location')
      .set('If-Match', String(v))
      .send({ address: 'x'.repeat(301) })
      .expect(400);
    await api.as(storeAdmin, otherId).get('/organization/location').expect(404);
    const other = await api.as(otherAdmin, otherId).get('/organization/location').expect(200);
    expect(other.body).toMatchObject({ address: null, latitude: null });
    expect(calls).toHaveLength(0);
  });
});
