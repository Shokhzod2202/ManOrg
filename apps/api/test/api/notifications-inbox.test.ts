import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/** Decided 2026-11-30: mark all read, and mark one unread again (like an e-mail inbox). */
let app: INestApplication;
let api: Api;
let w: World;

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

const unread = async () =>
  (await api.as(w.a.admin).get('/notifications?unread=true').expect(200)).body.items.length;

describe('notification inbox', () => {
  it('marks everything read at once, then one unread again', async () => {
    // Two people apply: two notices for the admin.
    for (const name of ['First Applicant', 'Second Applicant']) {
      const person = await api.register(name);
      await api.as(person).post(`/organizations/${w.a.id}/applications`).expect(201);
    }
    expect(await unread()).toBeGreaterThanOrEqual(2);
    const all = await api.as(w.a.admin).post('/notifications/read-all').expect(200);
    expect(all.body.marked).toBeGreaterThanOrEqual(2);
    expect(await unread()).toBe(0);

    const items = (await api.as(w.a.admin).get('/notifications').expect(200)).body.items;
    await api.as(w.a.admin).post(`/notifications/${items[0].id}/unread`).expect(204);
    expect(await unread()).toBe(1);
    await api.as(w.a.admin).post(`/notifications/${items[0].id}/read`).expect(204);
    expect(await unread()).toBe(0);
  });

  it('never touches another person’s notices', async () => {
    const items = (await api.as(w.a.admin).get('/notifications').expect(200)).body.items;
    await api.as(w.b.admin).post(`/notifications/${items[0].id}/unread`).expect(404);
    const other = await api.as(w.b.admin).post('/notifications/read-all').expect(200);
    expect(other.body.marked).toBeGreaterThanOrEqual(0);
    const still = (await api.as(w.a.admin).get('/notifications').expect(200)).body.items;
    expect(still.find((n: { id: string }) => n.id === items[0].id).readAt).not.toBeNull();
  });

  it('says who did what: contractor, delivery day and person', async () => {
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    await api
      .as(w.contractor.admin, w.contractor.id)
      .post('/orders')
      .send({
        providerId: w.a.id,
        deliveryDate: day,
        lines: [{ productId: w.a.productId, quantity: 4 }],
      })
      .expect(201);
    const items = (await api.as(w.a.admin).get('/notifications').expect(200)).body.items;
    const placed = items.find((n: { type: string }) => n.type === 'order.placed');
    expect(placed.details).toMatchObject({
      contractor: 'Corner Cafe',
      deliveryDate: day,
      by: 'Cafe Admin',
    });
    const applied = items.find((n: { type: string }) => n.type === 'application.created');
    expect(applied.details.by).toMatch(/Applicant/);
  });
});
