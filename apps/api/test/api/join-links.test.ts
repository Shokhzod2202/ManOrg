import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-07 (owner): a distributor shares a join link; a store that opens it sees the
 * distributor and asks to buy in one tap. The distributor still accepts the store. A new link or
 * turning it off stops the old one; stores already connected stay connected.
 */
let app: INestApplication;
let api: Api;
let dist: { id: string; admin: Session };
let other: { id: string; admin: Session };
let store: { id: string; admin: Session };
let store2: { id: string; admin: Session };

const parts = (path: string) => {
  const u = new URL(path, 'http://x');
  return { to: u.searchParams.get('to') as string, key: u.searchParams.get('key') as string };
};

async function org(name: string, type: 'distributor' | 'contractor') {
  const admin = await api.register(`${name} Admin`);
  const id = await api.createOrganization(admin, name, type);
  return { id, admin };
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  store = await org('Mezana Market', 'contractor');
  store2 = await org('Corner Mart', 'contractor');
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('store join links (decided 2026-12-07)', () => {
  let path = '';

  it('the distributor makes a link; only its admins see or change it', async () => {
    const d = () => api.as(dist.admin, dist.id);
    expect((await d().get('/market/join-link').expect(200)).body).toEqual({ link: null });
    const made = await d().post('/market/join-link').expect(201);
    path = made.body.link.path;
    expect(path).toMatch(new RegExp(`^/connect\\?to=${dist.id}&key=[A-Za-z0-9_-]{16,}$`));
    expect((await d().get('/market/join-link').expect(200)).body.link.path).toBe(path);
    // A store cannot make one, and another distributor sees only its own (none).
    await api.as(store.admin, store.id).post('/market/join-link').expect(403);
    expect(
      (await api.as(other.admin, other.id).get('/market/join-link').expect(200)).body.link,
    ).toBeNull();
    const audit = await auditFor(made.body.link.id, {
      organizationId: dist.id,
      userId: dist.admin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('store_join_link.create');
  });

  it('anyone with the link sees the distributor, without an account', async () => {
    const { to, key } = parts(path);
    const res = await api.http.get(`/api/v1/public/store-join/${to}/${key}`).expect(200);
    expect(res.body.supplier).toMatchObject({
      id: dist.id,
      name: 'Halal Wholesale',
      type: 'distributor',
      typeLabel: expect.any(String),
      products: 0,
    });
    await api.http.get(`/api/v1/public/store-join/${to}/${key}x`).expect(404);
    await api.http.get(`/api/v1/public/store-join/${other.id}/${key}`).expect(404);
    await api.http.get(`/api/v1/public/store-join/not-a-uuid/${key}`).expect(404);
  });

  it('a store asks in one tap, the distributor accepts; asking again is harmless', async () => {
    const { to, key } = parts(path);
    await api.http.post(`/api/v1/market/join/${to}/${key}`).expect(401);
    // Only a store asks.
    await api.as(other.admin, other.id).post(`/market/join/${to}/${key}`).expect(403);
    const res = await api.as(store.admin, store.id).post(`/market/join/${to}/${key}`).expect(201);
    expect(res.body).toMatchObject({
      status: 'pending',
      alreadySent: false,
      supplier: { id: dist.id, name: 'Halal Wholesale' },
    });
    // Not connected until the distributor accepts.
    const before = await api.as(dist.admin, dist.id).get('/market/customers').expect(200);
    expect(before.body.items).toEqual([
      expect.objectContaining({ linkId: res.body.id, status: 'pending' }),
    ]);
    const again = await api.as(store.admin, store.id).post(`/market/join/${to}/${key}`);
    expect(again.body).toMatchObject({ id: res.body.id, status: 'pending', alreadySent: true });
    // The distributor hears it as a store's request, and it is audited.
    const notes = await api.as(dist.admin).get('/notifications').expect(200);
    expect(JSON.stringify(notes.body)).toContain('application.created');
    const audit = await auditFor(res.body.id, {
      organizationId: store.id,
      userId: store.admin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('contractor_link.apply');
    // The distributor accepts; opening the link again says it is accepted.
    await api.as(dist.admin, dist.id).post(`/applications/${res.body.id}/approve`).expect(200);
    const suppliers = await api.as(store.admin, store.id).get('/market/suppliers').expect(200);
    expect(JSON.stringify(suppliers.body)).toContain(dist.id);
    const after = await api.as(store.admin, store.id).post(`/market/join/${to}/${key}`);
    expect(after.body).toMatchObject({ status: 'approved', alreadySent: true });
  });

  it('a store the distributor declined waits 7 days, as with any request', async () => {
    const { to, key } = parts(path);
    const res = await api.as(store2.admin, store2.id).post(`/market/join/${to}/${key}`).expect(201);
    await api.as(dist.admin, dist.id).post(`/applications/${res.body.id}/reject`).expect(200);
    const again = await api.as(store2.admin, store2.id).post(`/market/join/${to}/${key}`);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('REAPPLY_TOO_SOON');
  });

  it('a new link stops the old one; turning it off stops it; stores stay connected', async () => {
    const old = parts(path);
    const made = await api.as(dist.admin, dist.id).post('/market/join-link').expect(201);
    const now = parts(made.body.link.path);
    expect(now.key).not.toBe(old.key);
    await api.http.get(`/api/v1/public/store-join/${old.to}/${old.key}`).expect(404);
    await api.http.get(`/api/v1/public/store-join/${now.to}/${now.key}`).expect(200);
    await api.as(store.admin, store.id).delete('/market/join-link').expect(403);
    await api.as(dist.admin, dist.id).delete('/market/join-link').expect(204);
    await api.http.get(`/api/v1/public/store-join/${now.to}/${now.key}`).expect(404);
    await api.as(store.admin, store.id).post(`/market/join/${now.to}/${now.key}`).expect(404);
    await api.as(dist.admin, dist.id).delete('/market/join-link').expect(404);
    const suppliers = await api.as(store.admin, store.id).get('/market/suppliers').expect(200);
    expect(JSON.stringify(suppliers.body)).toContain(dist.id);
  });
});
