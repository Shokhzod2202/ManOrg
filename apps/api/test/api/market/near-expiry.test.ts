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

  // Decided 2026-12-30 (owner): a batch that would not sell in time suggests a price cut.
  it('suggests a price cut, which only a person puts on sale', async () => {
    type Lot = { price: number | null; sale: unknown; markdown: unknown; expired: boolean };
    const lots = async (as: ReturnType<typeof a>) =>
      (await as.get('/market/stock/expiring').expect(200)).body.items as Lot[];
    const [expired, soon] = await lots(a());
    expect(expired).toMatchObject({ expired: true, price: 1000, markdown: null });
    expect(soon).toMatchObject({
      price: 1000,
      sale: null,
      markdown: {
        leftOver: 3,
        percent: 20,
        salePrice: 800,
        until: addDays(today(), 7),
        belowCost: null,
      },
    });
    // An employee sees the batches, without prices or a suggestion.
    expect(await lots(api.as(clerk, orgA))).toMatchObject([
      { price: null, sale: null, markdown: null },
      { price: null, sale: null, markdown: null },
    ]);
    // Reading the suggestion changed nothing; the person sets the sale, and it is not repeated.
    await a()
      .put(`/market/products/${milkA}/sale`)
      .send({ salePrice: 800, until: addDays(today(), 7) })
      .expect(200);
    expect((await lots(a()))[1]).toMatchObject({
      sale: { salePrice: 800, until: addDays(today(), 7) },
      markdown: null,
    });
    await a().post(`/market/products/${milkA}/sale/end`).expect(200);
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

describe('fix a batch expiry date (decided 2026-12-19)', () => {
  type Lot = { lotId: string; expiresOn: string; expired: boolean; daysLeft: number };
  let juice: string;
  let lot: Lot;
  const wrong = () => addDays(today(), -30);
  const right = () => addDays(today(), 40);

  beforeAll(async () => {
    juice = await product(a(), 'Juice');
    await receive(a(), juice, -30, 5);
    const list = await a().get('/market/stock/expiring').expect(200);
    lot = (list.body.items as (Lot & { product: { id: string } })[]).find(
      (i) => i.product.id === juice,
    )!;
  });

  it('validates the body', async () => {
    const url = `/market/stock/lots/${lot.lotId}/expiry`;
    await a().put(url).send({ expiresOn: 'soon', was: wrong() }).expect(400);
    await a().put(url).send({ expiresOn: right() }).expect(400);
    await a().put(url).send({ expiresOn: wrong(), was: wrong() }).expect(400);
    await a().put(url).send({ expiresOn: '1990-01-01', was: wrong() }).expect(400);
    await a().put(url).send({ expiresOn: right(), was: wrong(), extra: 1 }).expect(400);
  });

  it('another organization cannot see or fix the batch', async () => {
    await b()
      .put(`/market/stock/lots/${lot.lotId}/expiry`)
      .send({ expiresOn: right(), was: wrong() })
      .expect(404);
  });

  it('refuses when the batch was changed since it was shown', async () => {
    const res = await a()
      .put(`/market/stock/lots/${lot.lotId}/expiry`)
      .send({ expiresOn: right(), was: addDays(today(), -29) })
      .expect(409);
    expect(res.body.code ?? res.body.error?.code).toBe('LOT_CHANGED');
  });

  it('an employee fixes the date; the batch leaves the list and the change is audited', async () => {
    const res = await api
      .as(clerk, orgA)
      .put(`/market/stock/lots/${lot.lotId}/expiry`)
      .send({ expiresOn: right(), was: wrong(), reason: 'Typed the wrong year' })
      .expect(200);
    expect(res.body).toMatchObject({ lotId: lot.lotId, expiresOn: right(), expired: false });
    expect(res.body.daysLeft).toBe(40);

    const list = await a().get('/market/stock/expiring').expect(200);
    expect((list.body.items as Lot[]).some((i) => i.lotId === lot.lotId)).toBe(false);

    const stock = await a().get('/market/stock').expect(200);
    expect(JSON.stringify(stock.body)).toContain(right());

    const audit = await asOwner({ organizationId: orgA, userId: adminA.userId }, (tx) =>
      tx.auditLog.findMany({ where: { organizationId: orgA, action: 'stock_lot.expiry' } }),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: clerk.userId,
      before: { expiresOn: wrong() },
      after: { expiresOn: right(), reason: 'Typed the wrong year' },
    });
  });

  it('an unknown batch is 404', async () => {
    await a()
      .put('/market/stock/lots/00000000-0000-4000-8000-000000000000/expiry')
      .send({ expiresOn: right(), was: wrong() })
      .expect(404);
  });
});
