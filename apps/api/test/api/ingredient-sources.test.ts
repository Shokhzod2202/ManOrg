import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-11-29: where ingredients are bought is a list of places with colours; an
 * ingredient has one or more. Admins add, rename, recolour and delete places.
 */
let app: INestApplication;
let api: Api;
let w: World;
const admin = () => api.as(w.a.admin, w.a.id);
const base = { packQuantity: 1, packUnit: 'kg', packPrice: 5000 };

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('places ingredients are bought', () => {
  let market: { id: string; name: string; color: string };
  let costco: { id: string };
  let sesame: { id: string; version: number };

  it('are made by admins with a colour and listed for everyone who sees ingredients', async () => {
    market = (await admin().post('/ingredient-sources').send({ name: 'Market' }).expect(201)).body;
    expect(market.color).toMatch(/^#[0-9a-f]{6}$/);
    costco = (
      await admin()
        .post('/ingredient-sources')
        .send({ name: 'Costco', color: '#dc2626' })
        .expect(201)
    ).body;
    const dup = await admin().post('/ingredient-sources').send({ name: 'market' }).expect(409);
    expect(dup.body.error.code).toBe('SOURCE_EXISTS');
    await api.as(w.a.employee, w.a.id).post('/ingredient-sources').send({ name: 'x' }).expect(403);
    const seen = await api.as(w.a.employee, w.a.id).get('/ingredient-sources').expect(200);
    expect(seen.body.items.map((s: { name: string }) => s.name)).toEqual(
      expect.arrayContaining(['Costco', 'Market']),
    );
    // Another organization's list does not include them.
    const other = await api.as(w.b.admin, w.b.id).get('/ingredient-sources').expect(200);
    expect(other.body.items.map((s: { id: string }) => s.id)).not.toContain(market.id);
  });

  it('can be several for one ingredient', async () => {
    const res = await admin()
      .post('/ingredients')
      .send({ name: 'Sesame', sourceIds: [market.id, costco.id], ...base })
      .expect(201);
    sesame = res.body;
    expect(res.body.sources).toEqual([
      { id: market.id, name: 'Market', color: market.color },
      { id: costco.id, name: 'Costco', color: '#dc2626' },
    ]);
    expect(res.body.source).toBe('Market, Costco');
    // Another organization's place is refused.
    const theirs = (
      await api.as(w.b.admin, w.b.id).post('/ingredient-sources').send({ name: 'Far' }).expect(201)
    ).body;
    await admin()
      .post('/ingredients')
      .send({ name: 'Nope', sourceIds: [theirs.id], ...base })
      .expect(400);
    await admin()
      .post('/ingredients')
      .send({ name: 'Nothing', ...base })
      .expect(400);
  });

  it('still takes names, as older clients and the bot send them', async () => {
    const res = await admin()
      .post('/ingredients')
      .send({ name: 'Rice', source: 'market, Lotte Mart', ...base })
      .expect(201);
    expect(res.body.sources.map((s: { name: string }) => s.name)).toEqual(['Market', 'Lotte Mart']);
  });

  it('renames and recolours everywhere, audited', async () => {
    await admin()
      .patch(`/ingredient-sources/${market.id}`)
      .send({ name: 'Central Market', color: '#16a34a' })
      .expect(200);
    const after = await admin().get(`/ingredients/${sesame.id}`).expect(200);
    expect(after.body.sources[0]).toEqual({
      id: market.id,
      name: 'Central Market',
      color: '#16a34a',
    });
    expect(after.body.source).toBe('Central Market, Costco');
    const audit = await auditFor(market.id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual([
      'ingredient_source.create',
      'ingredient_source.update',
    ]);
  });

  it('deletes a place from the list and from its ingredients; the others stay', async () => {
    await admin().delete(`/ingredient-sources/${costco.id}`).expect(204);
    const after = await admin().get(`/ingredients/${sesame.id}`).expect(200);
    expect(after.body.sources.map((s: { id: string }) => s.id)).toEqual([market.id]);
    expect(after.body.source).toBe('Central Market');
    const list = await admin().get('/ingredient-sources').expect(200);
    expect(list.body.items.map((s: { id: string }) => s.id)).not.toContain(costco.id);
    await admin().delete(`/ingredient-sources/${costco.id}`).expect(404);
  });

  it('changes an ingredient’s places from Edit', async () => {
    const current = await admin().get(`/ingredients/${sesame.id}`).expect(200);
    const res = await admin()
      .patch(`/ingredients/${sesame.id}`)
      .set('If-Match', String(current.body.version))
      .send({ sourceIds: [market.id] })
      .expect(200);
    expect(res.body.sources).toHaveLength(1);
  });
});
