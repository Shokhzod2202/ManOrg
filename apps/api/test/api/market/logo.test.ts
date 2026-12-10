/**
 * Decided 2026-12-10 (owner): every organization can upload a logo. Stores see their suppliers'
 * logos in a round cutout; clients see the store's logo at the top of the client app. Only admins
 * with market.profile.manage change it; each change is audited; nothing is deleted.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, PNG, type Session } from '../../helpers/app';
import { disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let distAdmin: Session;
let storeAdmin: Session;
let otherAdmin: Session;
let worker: Session;
let distId: string;
let storeId: string;
let otherId: string;

const dist = () => api.as(distAdmin, distId);
const store = () => api.as(storeAdmin, storeId);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  distAdmin = await api.register('Dist Admin');
  storeAdmin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Store');
  distId = await api.createOrganization(distAdmin, 'Istanbul Foods', 'distributor');
  storeId = await api.createOrganization(storeAdmin, 'Itaewon Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  worker = await api.hireEmployee(distId, distAdmin, 'Dist Worker');
  const applied = await store().post(`/organizations/${distId}/applications`).expect(201);
  await dist().post(`/applications/${applied.body.id}/approve`).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('organization logo', () => {
  it('starts without a logo', async () => {
    const res = await dist().get('/market/profile').expect(200);
    expect(res.body).toMatchObject({ logo: false, logoUrl: null });
  });

  it('uploads a logo, audits it, and shows it to the stores that buy from it', async () => {
    const res = await dist()
      .post('/market/profile/logo')
      .attach('file', PNG, 'logo.png')
      .expect(200);
    expect(res.body.logo).toBe(true);
    expect(res.body.logoUrl).toEqual(expect.any(String));
    const rows = await auditFor(distId, { organizationId: distId, userId: distAdmin.userId });
    expect(rows.find((r) => r.action === 'organization.logo')).toMatchObject({
      before: { logo: false },
      after: { logo: true },
    });
    const suppliers = await store().get('/market/suppliers').expect(200);
    expect(suppliers.body.items[0].organization).toMatchObject({
      id: distId,
      logoUrl: expect.any(String),
    });
  });

  it('refuses a file that is not a picture, and a missing file', async () => {
    const bad = await dist()
      .post('/market/profile/logo')
      .attach('file', Buffer.from('not a picture at all'), 'logo.png')
      .expect(400);
    expect(bad.body.error.fields.file).toBeDefined();
    await dist().post('/market/profile/logo').expect(400);
  });

  it('refuses staff without the profile permission', async () => {
    await api
      .as(worker, distId)
      .post('/market/profile/logo')
      .attach('file', PNG, 'x.png')
      .expect(403);
    await api.as(worker, distId).delete('/market/profile/logo').expect(403);
  });

  it('changes only the caller organization', async () => {
    await api
      .as(otherAdmin, otherId)
      .post('/market/profile/logo')
      .attach('file', PNG, 'o.png')
      .expect(200);
    await api
      .as(otherAdmin, distId)
      .post('/market/profile/logo')
      .attach('file', PNG, 'o.png')
      .expect(404);
    const mine = await store().get('/market/profile').expect(200);
    expect(mine.body.logo).toBe(false);
  });

  it('can be taken off; the profile PATCH cannot set it', async () => {
    await dist().patch('/market/profile').set('If-Match', '"1"').send({ logoKey: 'x' }).expect(400);
    const off = await dist().delete('/market/profile/logo').expect(200);
    expect(off.body).toMatchObject({ logo: false, logoUrl: null });
  });
});
