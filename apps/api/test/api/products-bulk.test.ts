import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-16 (owner): on the Products list, select mode changes halal status, category,
 * available to order and shown to stores for many products at once. Admins only; another
 * organization's product refuses the whole change; each changed product gets an audit row.
 */
let app: INestApplication;
let api: Api;
let dist: { id: string; admin: Session };
let other: { id: string; admin: Session };
let clerk: Session;
let rice: string;
let oil: string;
let dates: string;
let theirs: string;
let grains: string;
let theirCategory: string;

const d = () => api.as(dist.admin, dist.id);
const product = async (id: string) => (await d().get(`/market/products/${id}`).expect(200)).body;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  const org = async (name: string) => {
    const admin = await api.register(`${name} Admin`);
    return { id: await api.createOrganization(admin, name, 'distributor'), admin };
  };
  dist = await org('Halal Wholesale');
  other = await org('Other Wholesale');
  clerk = await api.hireEmployee(dist.id, dist.admin, 'Warehouse Clerk');
  const make = async (name: string) =>
    (await d().post('/market/products').send({ name }).expect(201)).body.id as string;
  rice = await make('Basmati rice');
  oil = await make('Sunflower oil');
  dates = await make('Medjool dates');
  theirs = (
    await api
      .as(other.admin, other.id)
      .post('/market/products')
      .send({ name: 'Their rice' })
      .expect(201)
  ).body.id;
  grains = (await d().post('/market/product-categories').send({ name: 'Grains' }).expect(201)).body
    .id;
  theirCategory = (
    await api
      .as(other.admin, other.id)
      .post('/market/product-categories')
      .send({ name: 'Theirs' })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app?.close();
  await disconnectDatabases();
});

describe('Products: change many at once', () => {
  it('sets halal status, category, ordering and visibility on every selected product', async () => {
    const res = await d()
      .post('/market/products/bulk-update')
      .send({
        ids: [rice, oil, rice],
        changes: { halalStatus: 'halal', typeId: grains, available: false, hidden: true },
      })
      .expect(200);
    expect(res.body).toEqual({ selected: 2, updated: 2, unchanged: 0 });
    for (const id of [rice, oil]) {
      const p = await product(id);
      expect(p).toMatchObject({ halalStatus: 'halal', available: false, hidden: true });
      expect(p.type).toMatchObject({ id: grains, name: 'Grains' });
      expect(p.version).toBe(2);
    }
    const untouched = await product(dates);
    expect(untouched).toMatchObject({ halalStatus: 'unknown', available: true, hidden: false });
    expect(untouched.type).toBeNull();
  });

  it('changes only the fields sent and leaves products that already match alone', async () => {
    const res = await d()
      .post('/market/products/bulk-update')
      .send({ ids: [rice, dates], changes: { hidden: true } })
      .expect(200);
    expect(res.body).toEqual({ selected: 2, updated: 1, unchanged: 1 });
    expect(await product(rice)).toMatchObject({ halalStatus: 'halal', version: 2 });
    expect(await product(dates)).toMatchObject({ hidden: true, halalStatus: 'unknown' });
  });

  it('takes products out of their category with null', async () => {
    await d()
      .post('/market/products/bulk-update')
      .send({ ids: [oil], changes: { typeId: null, hidden: false, available: true } })
      .expect(200);
    expect(await product(oil)).toMatchObject({ type: null, hidden: false, available: true });
  });

  it('writes an audit row per changed product with only what changed', async () => {
    const rows = (
      await auditFor(rice, { organizationId: dist.id, userId: dist.admin.userId })
    ).filter((r) => r.action === 'product.bulk_update');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.before).toEqual({
      halalStatus: 'unknown',
      typeId: null,
      available: true,
      hidden: false,
    });
    expect(rows[0]!.after).toEqual({
      halalStatus: 'halal',
      typeId: grains,
      available: false,
      hidden: true,
    });
  });

  it('refuses employees: only admins change products', async () => {
    await api
      .as(clerk, dist.id)
      .post('/market/products/bulk-update')
      .send({ ids: [rice], changes: { hidden: false } })
      .expect(403);
  });

  it('refuses the whole change when one product is another organization’s', async () => {
    await d()
      .post('/market/products/bulk-update')
      .send({ ids: [rice, theirs], changes: { halalStatus: 'not_halal' } })
      .expect(404);
    expect(await product(rice)).toMatchObject({ halalStatus: 'halal' });
    const their = await api.as(other.admin, other.id).get(`/market/products/${theirs}`).expect(200);
    expect(their.body.halalStatus).toBe('unknown');
  });

  it('refuses another organization’s category', async () => {
    await d()
      .post('/market/products/bulk-update')
      .send({ ids: [rice], changes: { typeId: theirCategory } })
      .expect(400);
  });

  it('validates the request', async () => {
    const bad = [
      { ids: [], changes: { hidden: true } },
      { ids: [rice], changes: {} },
      { ids: ['not-a-uuid'], changes: { hidden: true } },
      { ids: [rice], changes: { halalStatus: 'maybe' } },
      { ids: [rice], changes: { name: 'Renamed' } },
      { ids: [rice], changes: { hidden: true }, extra: 1 },
    ];
    for (const body of bad) await d().post('/market/products/bulk-update').send(body).expect(400);
  });
});
