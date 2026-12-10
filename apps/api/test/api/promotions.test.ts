import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md PRM-1 to PRM-7): a
 * distributor names store groups and promotes products to groups, tiers, all its stores or
 * public catalog visitors. Promoted products show first for those stores; a promotion never
 * changes a price; hidden products drop out; nothing is deleted.
 */
let app: INestApplication;
let api: Api;
let dist: { id: string; admin: Session };
let other: { id: string; admin: Session };
let halal: { id: string; admin: Session };
let corner: { id: string; admin: Session };
let clerk: Session;
let rice: string;
let oil: string;
let dates: string;
let vip: string;
let groupId: string;
let promoId: string;
let version: number;

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const inDays = (n: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
    new Date(Date.now() + n * 86_400_000),
  );

async function org(name: string, type: 'distributor' | 'contractor') {
  const admin = await api.register(`${name} Admin`);
  const id = await api.createOrganization(admin, name, type);
  return { id, admin };
}

const d = () => api.as(dist.admin, dist.id);

async function link(store: { id: string; admin: Session }) {
  const join = await d().post('/market/join-link').expect(201);
  const u = new URL(join.body.link.path, 'http://x');
  const r = await api
    .as(store.admin, store.id)
    .post(`/market/join/${u.searchParams.get('to')}/${u.searchParams.get('key')}`)
    .expect(201);
  await d().post(`/applications/${r.body.id}/approve`).expect(200);
  return r.body.id as string;
}

const promoted = async (store: { id: string; admin: Session }) =>
  (await api.as(store.admin, store.id).get(`/market/suppliers/${dist.id}/catalog`).expect(200)).body
    .promotions as { id: string; title: string; productIds: string[] }[];

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  halal = await org('Mezana Halal Mart', 'contractor');
  corner = await org('Corner Mart', 'contractor');
  clerk = await api.hireEmployee(halal.id, halal.admin, 'Mart Clerk');
  const product = async (name: string, anchorPrice: number, caseQuantity?: number) =>
    (
      await d()
        .post('/market/products')
        .send({ name, anchorPrice, ...(caseQuantity ? { caseQuantity } : {}) })
        .expect(201)
    ).body.id as string;
  rice = await product('Basmati rice', 12000, 4);
  oil = await product('Sunflower oil', 5000);
  dates = await product('Medjool dates', 9000);
  vip = (
    await d().post('/market/price-tiers').send({ name: 'VIP', discountPercent: 10 }).expect(201)
  ).body.id;
  await link(halal);
  const cornerLink = await link(corner);
  await d().put(`/market/customers/${cornerLink}/tier`).send({ tierId: vip }).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('store groups (PRM-1)', () => {
  it('the distributor names groups and puts its stores in them; audited', async () => {
    const g = await d().post('/market/store-groups').send({ name: 'Halal marts' }).expect(201);
    groupId = g.body.group.id;
    await d().post('/market/store-groups').send({ name: 'halal MARTS' }).expect(409);
    await d().post('/market/store-groups').send({ name: '' }).expect(400);
    const set = await d()
      .put(`/market/store-groups/${groupId}/stores`)
      .send({ storeIds: [halal.id] })
      .expect(200);
    expect(set.body.groups[0]).toMatchObject({ name: 'Halal marts', storeIds: [halal.id] });
    // Only stores that buy from this distributor.
    await d()
      .put(`/market/store-groups/${groupId}/stores`)
      .send({ storeIds: [other.id] })
      .expect(400);
    const audit = await auditFor(groupId, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['store_group.create', 'store_group.stores']);
  });

  it('only the distributor’s admins manage groups; others see their own', async () => {
    await api.as(halal.admin, halal.id).get('/market/store-groups').expect(403);
    await api
      .as(halal.admin, halal.id)
      .post('/market/store-groups')
      .send({ name: 'X' })
      .expect(403);
    expect(
      (await api.as(other.admin, other.id).get('/market/store-groups').expect(200)).body.items,
    ).toEqual([]);
    await api
      .as(other.admin, other.id)
      .put(`/market/store-groups/${groupId}/stores`)
      .send({ storeIds: [] })
      .expect(404);
  });
});

describe('promotions (PRM-2 to PRM-6)', () => {
  it('a promotion needs products from the catalog, an audience and sensible days', async () => {
    const base = {
      title: 'New from Ergül',
      productIds: [dates, rice],
      audience: { groupIds: [groupId] },
      startsOn: today(),
      endsOn: inDays(7),
    };
    await d()
      .post('/market/promotions')
      .send({ ...base, audience: {} })
      .expect(400);
    await d()
      .post('/market/promotions')
      .send({ ...base, productIds: [] })
      .expect(400);
    await d()
      .post('/market/promotions')
      .send({ ...base, productIds: [rice, rice] })
      .expect(400);
    await d()
      .post('/market/promotions')
      .send({ ...base, endsOn: inDays(-1) })
      .expect(400);
    await d()
      .post('/market/promotions')
      .send({ ...base, price: 1 })
      .expect(400);
    const otherProduct = (
      await api
        .as(other.admin, other.id)
        .post('/market/products')
        .send({ name: 'Theirs' })
        .expect(201)
    ).body.id;
    await d()
      .post('/market/promotions')
      .send({ ...base, productIds: [otherProduct] })
      .expect(400);
    const made = await d()
      .post('/market/promotions')
      .send({ ...base, note: 'Fresh this week' })
      .expect(201);
    promoId = made.body.promotion.id;
    version = made.body.promotion.version;
    expect(made.body.promotion).toMatchObject({
      title: 'New from Ergül',
      state: 'running',
      startsOn: today(),
      endsOn: inDays(7),
      products: [expect.objectContaining({ id: dates }), expect.objectContaining({ id: rice })],
    });
    const audit = await auditFor(promoId, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['promotion.create']);
  });

  it('only stores in the audience see it, first, at their own price', async () => {
    const mine = await promoted(halal);
    expect(mine).toEqual([
      expect.objectContaining({
        id: promoId,
        title: 'New from Ergül',
        note: 'Fresh this week',
        productIds: [dates, rice],
      }),
    ]);
    expect(await promoted(corner)).toEqual([]);
    // Placement only: the price is the store's own.
    const items = (
      await api.as(halal.admin, halal.id).get(`/market/suppliers/${dist.id}/catalog`).expect(200)
    ).body.items as { id: string; yourPrice: number }[];
    expect(items.find((i) => i.id === rice)?.yourPrice).toBe(12000);
    // A clerk does not browse suppliers, so sees no promotions either.
    await api.as(clerk, halal.id).get(`/market/suppliers/${dist.id}/catalog`).expect(403);
  });

  it('a tier audience reaches the VIP store; a hidden product drops out by itself', async () => {
    const t = await d()
      .post('/market/promotions')
      .send({
        title: 'VIP picks',
        productIds: [oil],
        audience: { tierIds: [vip] },
        startsOn: today(),
        endsOn: today(),
      })
      .expect(201);
    expect((await promoted(corner)).map((p) => p.id)).toEqual([t.body.promotion.id]);
    const before = (await d().get(`/market/products/${oil}`).expect(200)).body;
    await d()
      .patch(`/market/products/${oil}`)
      .set('If-Match', String(before.version))
      .send({ hidden: true })
      .expect(200);
    expect(await promoted(corner)).toEqual([]);
    const after = (await d().get(`/market/products/${oil}`).expect(200)).body;
    await d()
      .patch(`/market/products/${oil}`)
      .set('If-Match', String(after.version))
      .send({ hidden: false })
      .expect(200);
    await d().post(`/market/promotions/${t.body.promotion.id}/end`).expect(200);
    expect(await promoted(corner)).toEqual([]);
  });

  it('pausing hides it; resuming shows it; a stale version is refused', async () => {
    await d()
      .patch(`/market/promotions/${promoId}`)
      .set('If-Match', String(version + 5))
      .send({ status: 'paused' })
      .expect(409);
    const paused = await d()
      .patch(`/market/promotions/${promoId}`)
      .set('If-Match', String(version))
      .send({ status: 'paused' })
      .expect(200);
    expect(paused.body.promotion.state).toBe('paused');
    expect(await promoted(halal)).toEqual([]);
    const resumed = await d()
      .patch(`/market/promotions/${promoId}`)
      .set('If-Match', String(paused.body.promotion.version))
      .send({ status: 'active', audience: { groupIds: [groupId], publicVisitors: true } })
      .expect(200);
    version = resumed.body.promotion.version;
    expect(await promoted(halal)).toHaveLength(1);
    const audit = await auditFor(promoId, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['promotion.pause', 'promotion.resume']),
    );
  });

  it('public catalog visitors see promotions meant for them', async () => {
    const linkRes = await d().post('/market/catalog-link').expect(201);
    const page = await api.http
      .get(`/api/v1/public/catalog/${linkRes.body.link.token}`)
      .expect(200);
    expect(page.body.promotions).toEqual([
      expect.objectContaining({ id: promoId, productIds: [dates, rice] }),
    ]);
  });

  it('counts what stores saw, added and ordered while it ran', async () => {
    const s = () => api.as(halal.admin, halal.id);
    await s()
      .post(`/market/suppliers/${dist.id}/promotions/${promoId}/added`)
      .send({ productId: rice, quantity: 8 })
      .expect(200);
    await s()
      .post(`/market/suppliers/${dist.id}/promotions/${promoId}/added`)
      .send({ productId: oil, quantity: 1 })
      .expect(400);
    await api
      .as(corner.admin, corner.id)
      .post(`/market/suppliers/${dist.id}/promotions/${promoId}/added`)
      .send({ productId: rice, quantity: 1 })
      .expect(404);
    await api
      .as(clerk, halal.id)
      .post(`/market/suppliers/${dist.id}/promotions/${promoId}/added`)
      .send({ productId: rice, quantity: 1 })
      .expect(403);
    const sup = (await s().get('/market/suppliers').expect(200)).body.items.find(
      (x: { organization: { id: string } }) => x.organization.id === dist.id,
    );
    const day = sup.nextDeliveryDays.find((x: { open: boolean }) => x.open)?.date ?? inDays(1);
    await s()
      .post('/orders')
      .send({ providerId: dist.id, deliveryDate: day, lines: [{ productId: rice, quantity: 8 }] })
      .expect(201);
    const list = (await d().get('/market/promotions').expect(200)).body;
    const r = list.items.find((p: { id: string }) => p.id === promoId).results;
    expect(r).toMatchObject({ storesSaw: 1, added: 1, ordered: 2 });
    expect(r.publicViews).toBeGreaterThanOrEqual(1);
    expect(list.groups).toEqual([expect.objectContaining({ id: groupId })]);
    expect(list.tiers).toEqual([expect.objectContaining({ id: vip })]);
  });

  it('ending keeps it in the list; ended ones cannot be edited; nothing is deleted', async () => {
    const ended = await d().post(`/market/promotions/${promoId}/end`).expect(200);
    expect(ended.body.promotion.state).toBe('ended');
    expect(await promoted(halal)).toEqual([]);
    await d()
      .patch(`/market/promotions/${promoId}`)
      .set('If-Match', String(ended.body.promotion.version))
      .send({ title: 'Again' })
      .expect(409);
    expect(
      (await d().get('/market/promotions').expect(200)).body.items.map((p: { id: string }) => p.id),
    ).toContain(promoId);
    await api.as(other.admin, other.id).post(`/market/promotions/${promoId}/end`).expect(404);
    expect(
      (await api.as(other.admin, other.id).get('/market/promotions').expect(200)).body.items,
    ).toEqual([]);
  });

  it('archiving a group stops its promotions reaching its stores', async () => {
    const p = await d()
      .post('/market/promotions')
      .send({
        title: 'Group only',
        productIds: [dates],
        audience: { groupIds: [groupId] },
        startsOn: today(),
        endsOn: inDays(3),
      })
      .expect(201);
    expect((await promoted(halal)).map((x) => x.id)).toEqual([p.body.promotion.id]);
    await d().patch(`/market/store-groups/${groupId}`).send({ archived: true }).expect(200);
    expect(await promoted(halal)).toEqual([]);
    await d().patch(`/market/store-groups/${groupId}`).send({ archived: false }).expect(200);
  });
});
