import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/** Decided 2026-12-30: how much a store may owe its distributor, open orders counted. */
let app: INestApplication;
let api: Api;
type Org = { id: string; admin: Session };
let dist: Org;
let other: Org;
let shop: Org;
let clerk: Session;
let manager: Session;
let rice = '';
let linkId = '';
const d = () => api.as(dist.admin, dist.id);
const s = () => api.as(shop.admin, shop.id);
const day = (n: number) => addDays(localDate('Asia/Seoul'), n);
const url = () => `/market/customers/${linkId}/credit`;
const order = (date: string, quantity: number) => ({
  providerId: dist.id,
  deliveryDate: date,
  lines: [{ productId: rice, quantity }],
});

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  const org = async (name: string, type: 'distributor' | 'contractor') => {
    const admin = await api.register(`${name} Admin`);
    return { id: await api.createOrganization(admin, name, type), admin };
  };
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  shop = await org('Mezana Market', 'contractor');
  clerk = await api.hireEmployee(dist.id, dist.admin, 'Warehouse Clerk');
  manager = await api.hireEmployee(shop.id, shop.admin, 'Shop Clerk');
  rice = (await d().post('/market/products').send({ name: 'Rice', anchorPrice: 1000 }).expect(201))
    .body.id;
  linkId = await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, async (tx) => {
    const l = await tx.contractorLink.create({
      data: {
        organizationId: dist.id,
        contractorOrgId: shop.id,
        status: 'approved',
        requestedById: shop.admin.userId,
        cutoffDaysBefore: 0,
        cutoffTime: '23:59',
        autoConfirm: true,
      },
    });
    return l.id;
  });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('credit limit of a store', () => {
  it('only the distributor’s admins set it, audited; the store reads its own', async () => {
    const body = { limit: 10_000, block: false };
    await api.as(clerk, dist.id).put(url()).send(body).expect(403);
    await s().put(url()).send(body).expect(403);
    await api.as(other.admin, other.id).put(url()).send(body).expect(404);
    await api.as(other.admin, other.id).get(url()).expect(404);
    await api.as(other.admin, other.id).get(`/market/suppliers/${dist.id}/credit`).expect(403);
    await api.as(manager, shop.id).get(`/market/suppliers/${dist.id}/credit`).expect(403);
    await s().get(`/market/suppliers/${other.id}/credit`).expect(404);
    await d()
      .put(url())
      .send({ ...body, limit: -1 })
      .expect(400);
    await d().put(url()).send({ limit: 5 }).expect(400);

    expect((await s().get(`/market/suppliers/${dist.id}/credit`).expect(200)).body).toEqual({
      limit: null,
      block: false,
      owed: 0,
      onOrder: 0,
      left: null,
    });
    expect((await d().put(url()).send(body).expect(200)).body).toEqual({
      limit: 10_000,
      block: false,
      owed: 0,
      onOrder: 0,
      left: 10_000,
    });
    const [log] = (
      await auditFor(linkId, { organizationId: dist.id, userId: dist.admin.userId })
    ).filter((l) => l.action === 'contractor_link.credit');
    expect(log).toMatchObject({
      before: { creditLimit: null, creditBlock: false },
      after: { creditLimit: 10_000, creditBlock: false },
    });
  });

  it('confirms at once within the limit, and leaves an order past it for a person', async () => {
    const first = await s()
      .post('/orders')
      .send(order(day(1), 6))
      .expect(201);
    expect(first.body.confirmedAt).toBeTruthy();
    expect((await d().get(url()).expect(200)).body).toMatchObject({ onOrder: 6000, left: 4000 });

    const second = await s()
      .post('/orders')
      .send(order(day(2), 7))
      .expect(201);
    expect(second.body.confirmedAt).toBeNull();
    // The seller's people who see money see how far over it is; the store's order says nothing.
    const list = await d()
      .get(`/orders?from=${day(0)}&to=${day(5)}`)
      .expect(200);
    expect(
      (list.body.items as { id: string; creditOver: number | null }[]).map((o) => o.creditOver),
    ).toEqual([null, 3000]);
    expect((await d().get(`/orders/${second.body.id}`).expect(200)).body.creditOver).toBe(3000);
    expect((await s().get(`/orders/${second.body.id}`).expect(200)).body).not.toHaveProperty(
      'creditOver',
    );
    expect((await s().get(`/market/suppliers/${dist.id}/credit`).expect(200)).body.left).toBe(
      -3000,
    );
  });

  it('refuses an order past the limit when the distributor chose that', async () => {
    await d().put(url()).send({ limit: 14_000, block: true }).expect(200);
    const no = await s()
      .post('/orders')
      .send(order(day(3), 2))
      .expect(409);
    expect(no.body.error.code).toBe('CREDIT_LIMIT');
    // Exactly at the limit is fine.
    await s()
      .post('/orders')
      .send(order(day(3), 1))
      .expect(201);
  });

  it('counts a completed delivery as owed, once, and a payment frees credit', async () => {
    // The order of day 1 was for 6; 4 were delivered.
    const saved = await d()
      .put(`/deliveries/${shop.id}/${day(1)}`)
      .send({ lines: [{ productId: rice, deliveredQuantity: 4 }] })
      .expect(200);
    await d().post(`/deliveries/${saved.body.id}/complete`).expect(200);
    expect((await d().get(url()).expect(200)).body).toEqual({
      limit: 14_000,
      block: true,
      owed: 4000,
      onOrder: 8000,
      left: 2000,
    });
    await d()
      .post('/payments/logged')
      .send({
        contractorId: shop.id,
        amount: 3000,
        paymentDate: day(0),
        allocations: [{ deliveryId: saved.body.id, amount: 3000 }],
      })
      .expect(201);
    expect((await d().get(url()).expect(200)).body).toMatchObject({ owed: 1000, left: 5000 });
  });

  it('a change past the limit waits for a person even when changes are accepted at once', async () => {
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.organization.update({ where: { id: dist.id }, data: { orderChangesAutoAccept: true } }),
    );
    const list = await s()
      .get(`/orders?from=${day(0)}&to=${day(5)}`)
      .expect(200);
    const o = (list.body.items as { id: string; deliveryDate: string }[]).find(
      (x) => x.deliveryDate === day(2),
    )!;
    const change = (quantity: number) =>
      s()
        .post(`/orders/${o.id}/change-requests`)
        .send({ lines: [{ productId: rice, quantity }] })
        .expect(201);
    expect((await change(13)).body.status).toBe('open');
    // Ordering less is never held back.
    expect((await change(12)).body.status).toBe('closed');
  });

  it('no limit again: everything as before', async () => {
    const off = await d().put(url()).send({ limit: null, block: true }).expect(200);
    expect(off.body).toMatchObject({ limit: null, block: false, left: null });
    const o = await s()
      .post('/orders')
      .send(order(day(5), 500))
      .expect(201);
    expect(o.body.confirmedAt).toBeTruthy();
  });

  it('suggests a limit from what the store paid back, to the distributor’s admins only', async () => {
    const at = `${url()}/suggestion`;
    await api.as(clerk, dist.id).get(at).expect(403);
    await s().get(at).expect(403);
    await api.as(other.admin, other.id).get(at).expect(404);
    await d().get('/market/customers/not-an-id/credit/suggestion').expect(400);
    // One delivery and one payment so far say too little.
    expect((await d().get(at).expect(200)).body).toEqual({
      days: 90,
      paidBack: null,
      usualDelivery: null,
      suggested: null,
    });

    const on = (n: number) => new Date(`${day(n)}T00:00:00Z`);
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, async (tx) => {
      const pair = { organizationId: dist.id, contractorOrgId: shop.id };
      for (const [n, totalValue] of [
        [-120, 7_000],
        [-60, 200_000],
        [-50, 300_000],
        [-10, 250_000],
      ] as const)
        await tx.delivery.create({
          data: { ...pair, deliveryDate: on(n), status: 'completed', totalValue },
        });
      for (const [n, approvedAmount, status] of [
        [-45, 100_000, 'approved'],
        [-40, 407_000, 'approved'],
        [-5, 900_000, 'pending'],
      ] as const)
        await tx.payment.create({
          data: {
            ...pair,
            submittedById: shop.admin.userId,
            submittedAmount: approvedAmount,
            status,
            approvedAmount: status === 'approved' ? approvedAmount : null,
            paymentDate: on(n),
          },
        });
    });
    // 7,000 from before, then 507,000 owed and paid back; the 250,000 since is still owed.
    expect((await d().get(at).expect(200)).body).toEqual({
      days: 90,
      paidBack: 507_000,
      usualDelivery: 200_000,
      suggested: 710_000,
    });
    expect((await d().get(url()).expect(200)).body.limit).toBeNull();
  });
});
