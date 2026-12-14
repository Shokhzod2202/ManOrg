import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Prisma } from '../../src/generated/prisma/client';
import { OrderAutomationService } from '../../src/orders/order-automation.service';
import { Api, auditFor, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-10 (owner): order automation between a distributor and its stores. Order
 * prompts on the last day to order, standing orders made into drafts to confirm (never placed),
 * and auto-confirm for trusted stores within a limit. Bakeries are unchanged.
 */
let app: INestApplication;
let api: Api;
let automation: OrderAutomationService;
type Org = { id: string; admin: Session };
let dist: Org;
let other: Org;
let shop: Org;
let regular: Org;
let clerk: Session;
let rice = '';
let foreign = '';
/** 12:00 in Seoul on a fixed Monday, so the job's days are known. */
const NOON = new Date('2030-03-04T03:00:00Z');
const NEXT = '2030-03-05';
const d = () => api.as(dist.admin, dist.id);

async function link(storeId: string, by: Session) {
  await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
    tx.contractorLink.create({
      data: {
        organizationId: dist.id,
        contractorOrgId: storeId,
        status: 'approved',
        requestedById: by.userId,
        cutoffDaysBefore: 1,
        cutoffTime: '23:59',
      },
    }),
  );
}

const noticesOf = (user: Session, type: string) =>
  asOwner({ organizationId: dist.id, userId: user.userId }, (tx) =>
    tx.notification.findMany({
      where: { userId: user.userId, type },
      orderBy: { createdAt: 'asc' },
    }),
  );

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  automation = app.get(OrderAutomationService);
  const org = async (name: string, type: 'distributor' | 'contractor') => {
    const admin = await api.register(`${name} Admin`);
    return { id: await api.createOrganization(admin, name, type), admin };
  };
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  shop = await org('Mezana Market', 'contractor');
  regular = await org('Regular Mart', 'contractor');
  clerk = await api.hireEmployee(dist.id, dist.admin, 'Warehouse Clerk');
  rice = (await d().post('/market/products').send({ name: 'Rice', anchorPrice: 1000 }).expect(201))
    .body.id;
  foreign = (
    await api
      .as(other.admin, other.id)
      .post('/market/products')
      .send({ name: 'Elsewhere', anchorPrice: 1 })
      .expect(201)
  ).body.id;
  await link(shop.id, shop.admin);
  await link(regular.id, regular.admin);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('auto-confirm for trusted stores', () => {
  const place = (date: string, quantity: number) =>
    api
      .as(shop.admin, shop.id)
      .post('/orders')
      .send({ providerId: dist.id, deliveryDate: date, lines: [{ productId: rice, quantity }] })
      .expect(201);
  const day = (n: number) => addDays(localDate('Asia/Seoul'), n);

  it('only the distributor’s admins switch it, audited', async () => {
    const url = `/order-automation/stores/${shop.id}`;
    const body = { autoConfirm: true, autoConfirmMax: 5000 };
    await api.as(clerk, dist.id).put(url).send(body).expect(403);
    await api.as(shop.admin, shop.id).put(url).send(body).expect(403);
    await api.as(other.admin, other.id).put(url).send(body).expect(404);
    await d()
      .put(url)
      .send({ ...body, autoConfirmMax: -1 })
      .expect(400);
    const res = await d().put(url).send(body).expect(200);
    expect(
      res.body.stores.find((s: { contractor: { id: string } }) => s.contractor.id === shop.id),
    ).toMatchObject({ autoConfirm: true, autoConfirmMax: 5000 });
    const links = await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.contractorLink.findFirstOrThrow({ where: { contractorOrgId: shop.id } }),
    );
    const audit = await auditFor(links.id, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.at(-1)).toMatchObject({
      action: 'contractor_link.auto_confirm_set',
      before: { autoConfirm: false, autoConfirmMax: null },
      after: body,
    });
  });

  it('confirms an order within the limit at once, and leaves a bigger one to check', async () => {
    const small = await place(day(3), 3);
    expect(small.body.confirmedAt).not.toBeNull();
    const audit = await auditFor(small.body.id, {
      organizationId: dist.id,
      userId: dist.admin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual(['order.place', 'order.auto_confirm']);
    expect(audit[1]).toMatchObject({ after: { reason: 'auto_confirm', value: 3000, max: 5000 } });
    const told = await noticesOf(shop.admin, 'order.confirmed');
    expect(told.at(-1)!.payload).toMatchObject({ orderId: small.body.id, auto: true });
    const big = await place(day(4), 10);
    expect(big.body.confirmedAt).toBeNull();
    // A store not switched on is never confirmed on its own.
    const plain = await api
      .as(regular.admin, regular.id)
      .post('/orders')
      .send({
        providerId: dist.id,
        deliveryDate: day(3),
        lines: [{ productId: rice, quantity: 1 }],
      })
      .expect(201);
    expect(plain.body.confirmedAt).toBeNull();
  });
});

describe('order prompts', () => {
  it('only distributors set them; checked and versioned', async () => {
    await api.as(shop.admin, shop.id).get('/order-automation').expect(403);
    await api.as(clerk, dist.id).put('/order-automation/prompt').send({}).expect(403);
    await d()
      .put('/order-automation/prompt')
      .send({ version: 0, enabled: true, time: '9am' })
      .expect(400);
    const res = await d()
      .put('/order-automation/prompt')
      .send({ version: 0, enabled: true, time: '10:00' })
      .expect(200);
    // An older screen's one time is one reminder on the last day to order.
    expect(res.body.prompt).toEqual({
      version: 1,
      enabled: true,
      time: '10:00',
      reminders: [{ daysBefore: null, time: '10:00' }],
    });
    await d()
      .put('/order-automation/prompt')
      .send({ version: 0, enabled: true, time: '10:00' })
      .expect(409);
  });

  it('asks each store without an order on the last day to order, once', async () => {
    // Before the time: nothing.
    expect((await automation.runDue(new Date('2030-03-04T00:30:00Z'))).prompts).toBe(0);
    // Regular Mart already ordered for tomorrow.
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.order.create({
        data: {
          organizationId: dist.id,
          contractorOrgId: regular.id,
          deliveryDate: new Date(`${NEXT}T00:00:00Z`),
          placedById: regular.admin.userId,
          lines: { create: [{ productId: rice, productName: 'Rice', quantity: 1 }] },
        },
      }),
    );
    expect((await automation.runDue(NOON)).prompts).toBe(1);
    expect((await automation.runDue(NOON)).prompts).toBe(0);
    const asked = await noticesOf(shop.admin, 'order.prompt');
    expect(asked).toHaveLength(1);
    expect(asked[0]!.payload).toMatchObject({
      sellerId: dist.id,
      sellerName: 'Halal Wholesale',
      deliveryDate: NEXT,
      orderBy: '23:59',
    });
    expect(await noticesOf(regular.admin, 'order.prompt')).toHaveLength(0);
  });
});

describe('standing orders', () => {
  const url = () => `/standing-orders/${dist.id}`;
  const tuesday = new Date(`${NEXT}T00:00:00Z`).getUTCDay();

  it('only the store’s admin sets one, for its own suppliers and products', async () => {
    const body = {
      version: 0,
      enabled: true,
      weekdays: [tuesday],
      lines: [{ productId: rice, quantity: 4 }],
    };
    await d().get('/standing-orders').expect(403);
    await api.as(other.admin, other.id).put(url()).send(body).expect(403);
    await api.as(shop.admin, shop.id).put(`/standing-orders/${other.id}`).send(body).expect(404);
    await api
      .as(shop.admin, shop.id)
      .put(url())
      .send({ ...body, lines: [{ productId: foreign, quantity: 1 }] })
      .expect(400);
    await api
      .as(shop.admin, shop.id)
      .put(url())
      .send({ ...body, weekdays: [] })
      .expect(400);
    const res = await api.as(shop.admin, shop.id).put(url()).send(body).expect(200);
    expect(res.body.items[0]).toMatchObject({
      supplier: { id: dist.id, name: 'Halal Wholesale' },
      enabled: true,
      weekdays: [tuesday],
      version: 1,
      lines: [{ productId: rice, name: 'Rice', quantity: 4, available: true }],
    });
    await api.as(shop.admin, shop.id).put(url()).send(body).expect(409);
    const audit = await auditFor(dist.id, { organizationId: shop.id, userId: shop.admin.userId });
    expect(audit.at(-1)).toMatchObject({ action: 'standing_order.save', before: null });
  });

  it('becomes a draft to confirm, never an order, once per delivery day', async () => {
    const r = await automation.runDue(NOON);
    expect(r.standing).toBe(1);
    expect((await automation.runDue(NOON)).standing).toBe(0);
    const draft = await asOwner({ organizationId: shop.id, userId: shop.admin.userId }, (tx) =>
      tx.orderDraft.findFirstOrThrow({ where: { supplierOrgId: dist.id, closedAt: null } }),
    );
    expect(draft).toMatchObject({ userId: shop.admin.userId, source: 'standing_order' });
    expect(draft.deliveryDate!.toISOString().slice(0, 10)).toBe(NEXT);
    expect(draft.lines).toEqual([{ productId: rice, quantity: 4, name: 'Rice', unitPrice: null }]);
    const orders = await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.order.count({
        where: { contractorOrgId: shop.id, deliveryDate: new Date(`${NEXT}T00:00:00Z`) },
      }),
    );
    expect(orders).toBe(0);
    const due = await noticesOf(shop.admin, 'order.standing_due');
    expect(due).toHaveLength(1);
    expect(due[0]!.payload).toMatchObject({ deliveryDate: NEXT, drafted: 1, left: 0 });
  });
});

describe('several order reminders, like calendar alerts (decided 2026-12-14)', () => {
  let version = 1;
  const save = (reminders: { daysBefore: number | null; time: string }[], enabled = true) =>
    d().put('/order-automation/prompt').send({ version, enabled, reminders });
  const linkOf = (storeId: string) =>
    asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.contractorLink.findFirstOrThrow({ where: { contractorOrgId: storeId } }),
    );
  const setLink = (storeId: string, data: Record<string, unknown>) =>
    asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.contractorLink.updateMany({ where: { contractorOrgId: storeId }, data }),
    );
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+09:00`);

  it('checks the list, keeps one of each, sorts it, and audits the change', async () => {
    await save([{ daysBefore: 15, time: '09:00' }]).expect(400);
    await save([{ daysBefore: 1, time: '9am' }]).expect(400);
    await save(Array.from({ length: 6 }, (_, i) => ({ daysBefore: i, time: '09:00' }))).expect(400);
    await save([]).expect(400);
    await d().put('/order-automation/prompt').send({ version, enabled: true }).expect(400);
    const res = await save([
      { daysBefore: 0, time: '07:00' },
      { daysBefore: 3, time: '08:00' },
      { daysBefore: null, time: '10:00' },
      { daysBefore: 3, time: '08:00' },
    ]).expect(200);
    version = res.body.prompt.version;
    expect(res.body.prompt).toEqual({
      version: 2,
      enabled: true,
      time: '10:00',
      reminders: [
        { daysBefore: null, time: '10:00' },
        { daysBefore: 3, time: '08:00' },
        { daysBefore: 0, time: '07:00' },
      ],
    });
    const audit = await auditFor(dist.id, { organizationId: dist.id, userId: dist.admin.userId });
    expect(audit.at(-1)).toMatchObject({
      action: 'order_prompts.update',
      before: { enabled: true, reminders: [{ daysBefore: null, time: '10:00' }] },
      after: { enabled: true, reminders: res.body.prompt.reminders },
    });
  });

  it('sends each reminder once per store and delivery day, only while it can still order', async () => {
    // Monday noon. 3 days before: Thursday's delivery, both stores. The last-day reminder for
    // Tuesday already went to Mezana Market, and Regular Mart ordered for Tuesday. Neither store
    // has an order for today, so no "delivery is today" message.
    expect((await automation.runDue(NOON)).prompts).toBe(2);
    expect((await automation.runDue(NOON)).prompts).toBe(0);
    const asked = await noticesOf(shop.admin, 'order.prompt');
    expect(asked.map((n) => (n.payload as { deliveryDate: string }).deliveryDate)).toEqual([
      NEXT,
      '2030-03-07',
    ]);
    expect(asked[1]!.payload).toMatchObject({
      deliveryDate: '2030-03-07',
      orderBy: '23:59',
      orderByDate: '2030-03-06',
      closesLater: 1,
    });
    expect(asked[0]!.dedupeKey).not.toBe(asked[1]!.dedupeKey);
    expect(await noticesOf(regular.admin, 'order.prompt')).toHaveLength(1);
    expect((await linkOf(shop.id)).orderRemindersSent).toEqual({
      [NEXT]: ['last@10:00'],
      '2030-03-07': ['3@08:00'],
    });
  });

  it('does not ask again a store asked before reminders became a list', async () => {
    // Regular Mart was asked for Saturday by the old one reminder; Mezana Market was not.
    await setLink(regular.id, { orderPromptedFor: new Date('2030-03-09T00:00:00Z') });
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.contractorLink.updateMany({
        where: { contractorOrgId: regular.id },
        data: { orderRemindersSent: Prisma.DbNull },
      }),
    );
    version = (await save([{ daysBefore: null, time: '10:00' }]).expect(200)).body.prompt.version;
    expect((await automation.runDue(at('2030-03-08', '12:00'))).prompts).toBe(1);
    const sat = (user: Session) =>
      noticesOf(user, 'order.prompt').then((ns) =>
        ns.filter((n) => (n.payload as { deliveryDate: string }).deliveryDate === '2030-03-09'),
      );
    expect(await sat(shop.admin)).toHaveLength(1);
    expect(await sat(regular.admin)).toHaveLength(0);
    // Days already past are dropped from the sent list.
    expect(Object.keys((await linkOf(shop.id)).orderRemindersSent as object)).toEqual([
      '2030-03-09',
    ]);
  });

  it('on the delivery day, a store with an order is told its delivery is today', async () => {
    const order = (storeId: string, by: Session, date: string, expectedTime: string | null) =>
      asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
        tx.order.create({
          data: {
            organizationId: dist.id,
            contractorOrgId: storeId,
            deliveryDate: new Date(`${date}T00:00:00Z`),
            placedById: by.userId,
            expectedTime,
            lines: { create: [{ productId: rice, productName: 'Rice', quantity: 1 }] },
          },
        }),
      );
    // Mezana Market has an order for Wednesday 11th; Regular Mart has none that day.
    const placed = await order(shop.id, shop.admin, '2030-03-11', '14:00');
    version = (await save([{ daysBefore: 0, time: '09:00' }]).expect(200)).body.prompt.version;
    const asked = (await noticesOf(shop.admin, 'order.prompt')).length;
    expect((await automation.runDue(at('2030-03-11', '08:00'))).prompts).toBe(0);
    expect((await automation.runDue(at('2030-03-11', '09:30'))).prompts).toBe(1);
    expect((await automation.runDue(at('2030-03-11', '09:30'))).prompts).toBe(0);
    const today = await noticesOf(shop.admin, 'order.delivery_today');
    expect(today).toHaveLength(1);
    expect(today[0]!.payload).toEqual({
      sellerId: dist.id,
      sellerName: 'Halal Wholesale',
      deliveryDate: '2030-03-11',
      orderId: placed.id,
      expectedTime: '14:00',
    });
    expect(await noticesOf(regular.admin, 'order.delivery_today')).toHaveLength(0);
    // It is not an order reminder.
    expect(await noticesOf(shop.admin, 'order.prompt')).toHaveLength(asked);
    // A delivery already completed that day is not announced.
    await order(regular.id, regular.admin, '2030-03-12', null);
    await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
      tx.delivery.create({
        data: {
          organizationId: dist.id,
          contractorOrgId: regular.id,
          deliveryDate: new Date('2030-03-12T00:00:00Z'),
          status: 'completed',
          completedAt: new Date(),
        },
      }),
    );
    expect((await automation.runDue(at('2030-03-12', '10:00'))).prompts).toBe(0);
    expect(await noticesOf(regular.admin, 'order.delivery_today')).toHaveLength(0);
  });

  it('switched off, nothing is sent', async () => {
    version = (await save([{ daysBefore: 1, time: '09:00' }], false).expect(200)).body.prompt
      .version;
    expect((await automation.runDue(at('2030-03-12', '12:00'))).prompts).toBe(0);
  });
});

describe('bakeries are unchanged', () => {
  it('a bakery has no order automation', async () => {
    const admin = await api.register('Bakery Admin');
    const bakery = await api.createOrganization(admin, 'Corner Bakery', 'provider');
    await api.as(admin, bakery).get('/order-automation').expect(403);
  });
});
