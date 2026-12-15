/**
 * Near expiry: the organization's window (default 7), lots already expired, a write-off
 * of one lot, and one daily notice per organization per local day.
 */
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { JobsService } from '../../../src/jobs/jobs.service';
import { InventoryService } from '../../../src/market/inventory.service';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

let app: INestApplication;
let api: Api;
let adminA: Session;
let adminB: Session;
let clerk: Session;
let orgA: string;
let orgB: string;
let emptyId: string;
let milkA: string;

const today = () => localDate('Asia/Seoul');
const a = () => api.as(adminA, orgA);
const b = () => api.as(adminB, orgB);

async function product(as: ReturnType<typeof a>, name: string) {
  return (await as.post('/market/products').send({ name, anchorPrice: 1000 }).expect(201)).body
    .id as string;
}

async function receive(as: ReturnType<typeof a>, productId: string, days: number, quantity = 2) {
  await as
    .post('/market/stock/receive')
    .send({
      lines: [{ productId, quantity, expiresOn: addDays(today(), days) }],
    })
    .expect(200);
}

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  adminA = await api.register('Near A');
  adminB = await api.register('Near B');
  orgA = await api.createOrganization(adminA, 'Near Mart', 'contractor');
  orgB = await api.createOrganization(adminB, 'Tight Mart', 'contractor');
  emptyId = await api.createOrganization(adminA, 'Empty Mart', 'contractor');
  clerk = await api.hireEmployee(orgA, adminA, 'Near Clerk');
  milkA = await product(a(), 'Milk');
  await receive(a(), milkA, 8, 4);
  await receive(a(), milkA, 7, 3);
  await receive(a(), milkA, -2, 2);
  const milkB = await product(b(), 'Yogurt');
  await receive(b(), milkB, 3, 5);
  await receive(b(), milkB, 2, 1);
  await receive(b(), milkB, -1, 6);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('near expiry list', () => {
  it('uses 7 days when the organization has not chosen, and includes expired lots', async () => {
    const res = await a().get('/market/stock/expiring').expect(200);
    expect(res.body.windowDays).toBe(7);
    const items = res.body.items as {
      expiresOn: string;
      daysLeft: number;
      expired: boolean;
      quantity: number;
      product: { name: string };
    }[];
    expect(items.map((i) => i.product.name)).toEqual(['Milk', 'Milk']);
    expect(items.map((i) => i.expiresOn)).toEqual([addDays(today(), -2), addDays(today(), 7)]);
    expect(items[0]).toMatchObject({ expired: true, quantity: 2, daysLeft: -2 });
    expect(items[1]).toMatchObject({ expired: false, quantity: 3, daysLeft: 7 });
    expect(items.some((i) => i.expiresOn === addDays(today(), 8))).toBe(false);
  });

  it('uses the organization’s own window, and a days query overrides it', async () => {
    const set = await b().put('/market/stock/settings').send({ nearExpiryDays: 2 }).expect(200);
    expect(set.body.nearExpiryDays).toBe(2);
    const tight = await b().get('/market/stock/expiring').expect(200);
    expect(tight.body.windowDays).toBe(2);
    const dates = (tight.body.items as { expiresOn: string }[]).map((i) => i.expiresOn);
    expect(dates).toEqual([addDays(today(), -1), addDays(today(), 2)]);
    const wider = await b().get('/market/stock/expiring?days=3').expect(200);
    expect(wider.body.windowDays).toBe(3);
    expect((wider.body.items as { expiresOn: string }[]).map((i) => i.expiresOn)).toContain(
      addDays(today(), 3),
    );
  });

  it('does not show another organization’s lots, and a clerk cannot change the window', async () => {
    const other = await a().get('/market/stock/expiring').expect(200);
    expect(
      (other.body.items as { product: { name: string } }[]).every((i) => i.product.name === 'Milk'),
    ).toBe(true);
    await api.as(adminA, orgB).get('/market/stock/expiring').expect(404);
    await api.as(clerk, orgA).put('/market/stock/settings').send({ nearExpiryDays: 1 }).expect(403);
    await a().put('/market/stock/settings').send({ nearExpiryDays: 400 }).expect(400);
    const cleared = await a()
      .put('/market/stock/settings')
      .send({ nearExpiryDays: null })
      .expect(200);
    expect(cleared.body.nearExpiryDays).toBeNull();
    expect((await a().get('/market/stock/expiring').expect(200)).body.windowDays).toBe(7);
  });

  it('writes off the named lot and leaves a sooner lot', async () => {
    const list = await a().get('/market/stock/expiring').expect(200);
    const later = (
      list.body.items as { lotId: string; expiresOn: string; quantity: number }[]
    ).find((i) => i.expiresOn === addDays(today(), 7))!;
    const sooner = addDays(today(), -2);
    await a()
      .post('/market/stock/out')
      .send({
        kind: 'waste',
        reason: 'Near expiry',
        lines: [{ productId: milkA, quantity: later.quantity, lotId: later.lotId }],
      })
      .expect(200);
    const after = await a().get('/market/stock/expiring').expect(200);
    const left = after.body.items as { expiresOn: string; quantity: number }[];
    expect(left.find((i) => i.expiresOn === sooner)?.quantity).toBe(2);
    expect(left.find((i) => i.expiresOn === addDays(today(), 7))).toBeUndefined();
  });
});

describe('daily near-expiry notice', () => {
  const countOf = (orgId: string) =>
    asOwner({ organizationId: orgId, userId: adminA.userId }, (tx) =>
      tx.notification.count({ where: { organizationId: orgId, type: 'stock.near_expiry' } }),
    );

  it('sends one notice per organization per day, and none when nothing is near expiry', async () => {
    const jobs = app.get(JobsService);
    await jobs.run('stock-expiry');
    expect(await countOf(orgA)).toBe(1);
    expect(await countOf(emptyId)).toBe(0);
    await jobs.run('stock-expiry');
    expect(await countOf(orgA)).toBe(1);

    const tomorrow = new Date(`${addDays(today(), 1)}T03:00:00Z`);
    await app.get(InventoryService).sendExpiryAlerts(tomorrow);
    expect(await countOf(orgA)).toBe(2);
  });
});
