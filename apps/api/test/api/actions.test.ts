import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/**
 * Decided 2026-12-11 (owner): Today's "Actions needed" lists everything waiting for the caller's
 * decision in this organization, read from the records, shown only to people allowed to act, and
 * gone once it is handled.
 */
let app: INestApplication;
let api: Api;
let w: World;
let bunId: string;
const day = addDays(localDate('Asia/Seoul'), -2);
type Group = { kind: string; count: number; since: string; names: string[] };
const groups = async (session: World['a']['admin'], orgId: string) =>
  (await api.as(session, orgId).get('/actions').expect(200)).body as {
    items: Group[];
    total: number;
  };
const kind = (r: { items: Group[] }, k: string) => r.items.find((g) => g.kind === k);

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  bunId = (
    await api
      .as(w.a.admin, w.a.id)
      .post('/products')
      .send({ name: 'Bun', minutesPer10: 10, unitPrice: 1000 })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('GET /actions', () => {
  it('needs a signed-in person', async () => {
    await api.http.get('/api/v1/actions').expect(401);
  });

  it('shows an admin who applied to join and which stores asked to buy', async () => {
    const a = await groups(w.a.admin, w.a.id);
    expect(kind(a, 'staff.application')?.count).toBe(1);
    expect(kind(a, 'stores.request')).toBeUndefined();
    const b = await groups(w.b.admin, w.b.id);
    expect(kind(b, 'staff.application')?.count).toBe(1);
    expect(kind(b, 'stores.request')).toMatchObject({ count: 1, names: ['Night Diner'] });
    expect(b.total).toBe(2);
  });

  it('shows staff only what they may decide', async () => {
    const r = await groups(w.a.employee, w.a.id);
    expect(kind(r, 'staff.application')).toBeUndefined();
    expect(kind(r, 'stores.request')).toBeUndefined();
  });

  it("never shows another organization's records", async () => {
    // Bakery B's store request is not Bakery A's, and the store sees none of the bakeries' staff.
    const a = await groups(w.a.admin, w.a.id);
    expect(a.items.flatMap((g) => g.names)).not.toContain('Night Diner');
    const store = await groups(w.contractor.admin, w.contractor.id);
    expect(kind(store, 'staff.application')).toBeUndefined();
    // Asking as Bakery A without being its member finds nothing.
    await api.as(w.b.admin, w.a.id).get('/actions').expect(404);
  });

  it('lists a delivery to approve for the store until it is approved', async () => {
    await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
      tx.order.create({
        data: {
          organizationId: w.a.id,
          contractorOrgId: w.contractor.id,
          deliveryDate: new Date(`${day}T00:00:00Z`),
          placedById: w.contractor.admin.userId,
          lines: { create: [{ productId: bunId, productName: 'Bun', quantity: 10 }] },
        },
      }),
    );
    const bakery = api.as(w.a.admin, w.a.id);
    // The bakery asks this store to approve its deliveries (off by default).
    await bakery
      .put(`/contractors/${w.contractor.id}/store-approval`)
      .send({ on: true })
      .expect(200);
    const saved = await bakery
      .put(`/deliveries/${w.contractor.id}/${day}`)
      .send({ lines: [{ productId: bunId, deliveredQuantity: 10 }] })
      .expect(200);
    const done = await bakery.post(`/deliveries/${saved.body.id}/complete`).expect(200);
    expect(done.body.status).toBe('completed');
    const before = await groups(w.contractor.admin, w.contractor.id);
    expect(kind(before, 'deliveries.approve')).toMatchObject({ count: 1, names: ['Alpha Bakery'] });
    expect(kind(await groups(w.a.admin, w.a.id), 'deliveries.approve')).toBeUndefined();
    await api
      .as(w.contractor.admin, w.contractor.id)
      .post(`/deliveries/${saved.body.id}/confirm`)
      .expect(200);
    expect(
      kind(await groups(w.contractor.admin, w.contractor.id), 'deliveries.approve'),
    ).toBeUndefined();
  });

  it('shows a correction to the side that decides, not the side that asked', async () => {
    const list = await api
      .as(w.contractor.admin, w.contractor.id)
      .get(`/deliveries?from=${day}&to=${day}`)
      .expect(200);
    const id = list.body.items[0].id as string;
    await api
      .as(w.contractor.admin, w.contractor.id)
      .post(`/deliveries/${id}/change-requests`)
      .send({ lines: [{ productId: bunId, deliveredQuantity: 8 }], reason: 'Two missing' })
      .expect(201);
    expect(kind(await groups(w.a.admin, w.a.id), 'deliveries.correction')).toMatchObject({
      count: 1,
      names: ['Corner Cafe'],
    });
    expect(
      kind(await groups(w.contractor.admin, w.contractor.id), 'deliveries.correction'),
    ).toBeUndefined();
  });
});
