import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { Api, auditFor, createTestApp, PNG, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/** F-001 delivery-based financial tracking: the test scenarios of its section 8. */
let app: INestApplication;
let api: Api;
let w: World;
let deli: { id: string; admin: Session };
const today = () => localDate('Asia/Seoul');
const ago = (n: number) => addDays(today(), -n);
const admin = () => api.as(w.a.admin, w.a.id);
const cafe = () => api.as(w.contractor.admin, w.contractor.id);

/** Records a delivery for a past day (orders cannot be placed in the past, so it is inserted). */
async function deliver(contractorId: string, date: string, ordered: number, delivered: number) {
  await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, async (tx) => {
    const admin = await tx.membership
      .findFirst({ where: { organizationId: contractorId, role: 'admin' } })
      .catch(() => null);
    await tx.order.create({
      data: {
        organizationId: w.a.id,
        contractorOrgId: contractorId,
        deliveryDate: new Date(`${date}T00:00:00Z`),
        placedById: admin?.userId ?? w.contractor.admin.userId,
        lines: {
          create: [{ productId: w.a.productId, productName: 'Alpha Bread', quantity: ordered }],
        },
      },
    });
  });
  const saved = await admin()
    .put(`/deliveries/${contractorId}/${date}`)
    .send({ lines: [{ productId: w.a.productId, deliveredQuantity: delivered }] })
    .expect(200);
  const done = await admin().post(`/deliveries/${saved.body.id}/complete`).expect(200);
  return done.body as {
    id: string;
    totalValue: number;
    lines: { unitPrice: number; lineValue: number }[];
  };
}

async function pay(amount: number, by = cafe()) {
  const res = await by
    .post('/payments')
    .field('providerId', w.a.id)
    .field('amount', String(amount))
    .attach('proof', PNG, 'receipt.png')
    .expect(201);
  return res.body as { id: string; status: string };
}

const outstanding = async (contractorId = w.contractor.id) =>
  (await admin().get(`/finance/summary?contractor_id=${contractorId}`).expect(200)).body
    .contractors[0].outstanding as number;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
  const deliAdmin = await api.register('Deli Admin');
  const deliId = await api.createOrganization(deliAdmin, 'Green Deli', 'contractor');
  const link = await api
    .as(deliAdmin, deliId)
    .post(`/organizations/${w.a.id}/applications`)
    .expect(201);
  await admin().post(`/applications/${link.body.id}/approve`).expect(200);
  deli = { id: deliId, admin: deliAdmin };
  // These scenarios follow DEL-5: each store approves its deliveries (decided 2026-12-07: a
  // seller's switch, off by default).
  for (const store of [w.contractor.id, deliId])
    await admin().put(`/contractors/${store}/store-approval`).send({ on: true }).expect(200);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('prices and delivery value (FIN-1 to FIN-5)', () => {
  it('ordered 30, delivered 20 at 1,000 won gives 20,000 won', async () => {
    const d = await deliver(w.contractor.id, ago(60), 30, 20);
    expect(d.totalValue).toBe(20_000);
    expect(d.lines[0]).toMatchObject({ unitPrice: 1000, lineValue: 20_000 });
  });

  it('a later price change never changes a past delivery', async () => {
    const before = (
      await admin()
        .get(`/finance/deliveries?contractor_id=${w.contractor.id}&from=${ago(61)}&to=${ago(59)}`)
        .expect(200)
    ).body.items[0];
    await admin().put(`/products/${w.a.productId}/price`).send({ unitPrice: 1200 }).expect(200);
    const after = (
      await admin()
        .get(`/finance/deliveries?contractor_id=${w.contractor.id}&from=${ago(61)}&to=${ago(59)}`)
        .expect(200)
    ).body.items[0];
    expect(after.totalValue).toBe(before.totalValue);
    const history = await admin().get(`/products/${w.a.productId}/prices`).expect(200);
    expect(history.body.items.map((p: { unitPrice: number }) => p.unitPrice)).toEqual([1200, 1000]);
    const audit = await auditFor(w.a.productId, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(
      audit.find(
        (a) =>
          a.action === 'product.price' && (a.after as { unitPrice: number }).unitPrice === 1200,
      ),
    ).toBeTruthy();
    await admin().put(`/products/${w.a.productId}/price`).send({ unitPrice: 1000 }).expect(200);
  });

  it('a product without a price cannot be delivered', async () => {
    const image = await admin().post('/product-images').attach('file', PNG, 'x.png').expect(201);
    const product = await admin()
      .post('/products')
      .send({
        name: 'Unpriced Bun',
        imageKey: image.body.imageKey,
        minutesPer10: 5,
        ingredients: [{ ingredientId: w.a.ingredientId }],
      })
      .expect(201);
    const date = ago(58);
    const saved = await admin()
      .put(`/deliveries/${w.contractor.id}/${date}`)
      .send({ lines: [{ productId: product.body.id, deliveredQuantity: 5 }] })
      .expect(200);
    const res = await admin().post(`/deliveries/${saved.body.id}/complete`).expect(422);
    expect(res.body.error).toMatchObject({ code: 'PRICE_MISSING' });
    expect(res.body.error.message).toContain('Unpriced Bun');
  });

  it('prices are for admins; employees do not see money', async () => {
    await api
      .as(w.a.employee, w.a.id)
      .put(`/products/${w.a.productId}/price`)
      .send({ unitPrice: 1 })
      .expect(403);
    await api.as(w.a.employee, w.a.id).get('/finance/summary').expect(403);
    const catalog = await cafe().get(`/catalog?provider_id=${w.a.id}`).expect(200);
    expect(catalog.body.items.find((i: { id: string }) => i.id === w.a.productId).unitPrice).toBe(
      1000,
    );
  });
});

describe('payments (PAY-1 to PAY-8)', () => {
  let big: string;

  it('400,000 delivered and 250,000 approved leaves 150,000; a pending payment changes nothing', async () => {
    const start = await outstanding();
    big = (await deliver(w.contractor.id, ago(50), 400, 400)).id;
    expect(await outstanding()).toBe(start + 400_000);
    const p = await pay(250_000);
    expect(p.status).toBe('pending');
    expect(await outstanding()).toBe(start + 400_000);
    await admin()
      .post(`/payments/${p.id}/approve`)
      .send({
        approvedAmount: 250_000,
        paymentDate: ago(49),
        allocations: [{ deliveryId: big, amount: 250_000 }],
      })
      .expect(200);
    expect(await outstanding()).toBe(start + 150_000);
    const pending = await pay(150_000);
    const summary = (
      await admin().get(`/finance/summary?contractor_id=${w.contractor.id}`).expect(200)
    ).body.contractors[0];
    expect(summary).toMatchObject({ outstanding: start + 150_000, pendingPayments: 150_000 });
    // F2: the contractor may withdraw it before review.
    await cafe().post(`/payments/${pending.id}/cancel`).expect(200);
  });

  it('a rejection needs a reason and never changes a balance', async () => {
    const before = await outstanding();
    const p = await pay(10_000);
    await admin().post(`/payments/${p.id}/reject`).send({}).expect(400);
    await admin().post(`/payments/${p.id}/reject`).send({ reason: '' }).expect(400);
    const res = await admin()
      .post(`/payments/${p.id}/reject`)
      .send({ reason: 'Receipt is unreadable' })
      .expect(200);
    expect(res.body).toMatchObject({
      status: 'rejected',
      rejectionReason: 'Receipt is unreadable',
    });
    expect(await outstanding()).toBe(before);
    const mine = await cafe().get('/payments').expect(200);
    expect(mine.body.items.find((x: { id: string }) => x.id === p.id).rejectionReason).toBe(
      'Receipt is unreadable',
    );
  });

  it('one 300,000 payment across three deliveries; too much on one is refused', async () => {
    const ds = [];
    for (const n of [47, 46, 45]) ds.push((await deliver(w.contractor.id, ago(n), 100, 100)).id);
    const p = await pay(300_000);
    const tooMuch = await admin()
      .post(`/payments/${p.id}/approve`)
      .send({
        approvedAmount: 300_000,
        paymentDate: ago(44),
        allocations: [{ deliveryId: ds[0], amount: 300_000 }],
      })
      .expect(400);
    expect(tooMuch.body.error.fields.allocations[0]).toContain('100000 won left');
    await admin()
      .post(`/payments/${p.id}/approve`)
      .send({
        approvedAmount: 300_000,
        paymentDate: ago(44),
        allocations: [
          { deliveryId: ds[0], amount: 100_000 },
          { deliveryId: ds[1], amount: 100_000 },
        ],
      })
      .expect(400);
    await admin()
      .post(`/payments/${p.id}/approve`)
      .send({
        approvedAmount: 250_000,
        paymentDate: ago(44),
        allocations: [
          { deliveryId: ds[0], amount: 100_000 },
          { deliveryId: ds[1], amount: 100_000 },
          { deliveryId: ds[2], amount: 50_000 },
        ],
      })
      .expect(200);
    const list = await admin()
      .get(`/finance/deliveries?contractor_id=${w.contractor.id}&from=${ago(47)}&to=${ago(45)}`)
      .expect(200);
    expect(
      list.body.items.map((d: { paidValue: number; remainingValue: number }) => [
        d.paidValue,
        d.remainingValue,
      ]),
    ).toEqual([
      [50_000, 50_000],
      [100_000, 0],
      [100_000, 0],
    ]);
    const audit = await auditFor(p.id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['payment.submit', 'payment.approve']),
    );
  });

  it("a contractor never sees another contractor's payments or proof", async () => {
    const p = await pay(5_000);
    const other = await api
      .as(deli.admin, deli.id)
      .get(`/payments?provider_id=${w.a.id}`)
      .expect(200);
    expect(other.body.items.map((x: { id: string }) => x.id)).not.toContain(p.id);
    await api.as(deli.admin, deli.id).post(`/payments/${p.id}/cancel`).expect(404);
    await api.as(deli.admin, deli.id).get(`/finance/summary?provider_id=${w.b.id}`).expect(404);
    const mine = await cafe().get('/payments').expect(200);
    expect(mine.body.items.find((x: { id: string }) => x.id === p.id).proofUrl).toEqual(
      expect.any(String),
    );
    await cafe().post(`/payments/${p.id}/cancel`).expect(200);
  });

  it('accepts images and PDFs as proof, nothing else', async () => {
    await cafe()
      .post('/payments')
      .field('providerId', w.a.id)
      .field('amount', '1000')
      .attach('proof', Buffer.from('hello, not a receipt'), 'x.txt')
      .expect(400);
    const pdf = await cafe()
      .post('/payments')
      .field('providerId', w.a.id)
      .field('amount', '1000')
      .attach('proof', Buffer.from('%PDF-1.7\n%%EOF'), 'receipt.pdf')
      .expect(201);
    expect(pdf.body.proofType).toBe('application/pdf');
    await cafe().post(`/payments/${pdf.body.id}/cancel`).expect(200);
    await cafe().post('/payments').field('providerId', w.a.id).field('amount', '1000').expect(400);
  });
});

describe('settlement (SET-1 to SET-6)', () => {
  const p1 = () => ({ startDate: ago(40), endDate: ago(29), kind: 'mid_month' });
  const p2 = () => ({ startDate: ago(28), endDate: ago(11), kind: 'month_end' });
  const p3 = () => ({ startDate: ago(10), endDate: addDays(today(), 20), kind: 'mid_month' });

  it('closing a period with 150,000 unpaid carries 150,000 into the next one', async () => {
    const res = await admin()
      .put(`/contractors/${deli.id}/settlement-schedule`)
      .send({ periods: [p1(), p2(), p3()] })
      .expect(200);
    expect(res.body.items).toHaveLength(3);
    await deliver(deli.id, ago(35), 150, 150);
    await admin().post(`/settlement-reports/${res.body.items[2].id}/close`).expect(409);
    await admin().post(`/settlement-reports/${res.body.items[1].id}/close`).expect(409);
    const closed = await admin()
      .post(`/settlement-reports/${res.body.items[0].id}/close`)
      .expect(200);
    expect(closed.body).toMatchObject({
      status: 'closed',
      openingBalance: 0,
      deliveredValue: 150_000,
      approvedPayments: 0,
      closingBalance: 150_000,
    });
    const schedule = await admin()
      .get(`/settlement-schedules?contractor_id=${deli.id}`)
      .expect(200);
    expect(schedule.body.items[1]).toMatchObject({ status: 'open', openingBalance: 150_000 });
  });

  it('a delivery corrected after closing becomes an adjustment; the closed report never changes', async () => {
    const schedule = (
      await admin().get(`/settlement-schedules?contractor_id=${deli.id}`).expect(200)
    ).body.items;
    const before = await admin().get(`/settlement-reports/${schedule[0].id}`).expect(200);
    // The contractor asks for a correction on the closed day; the bakery approves it.
    const d = (
      await admin()
        .get(`/deliveries/${deli.id}/${ago(35)}`)
        .expect(200)
    ).body;
    await api.as(deli.admin, deli.id).post(`/deliveries/${d.id}/confirm`).expect(200);
    const change = await api
      .as(deli.admin, deli.id)
      .post(`/deliveries/${d.id}/change-requests`)
      .send({
        lines: [{ productId: w.a.productId, deliveredQuantity: 140 }],
        reason: 'Ten were missing',
      })
      .expect(201);
    const requestId = change.body.pendingChange.id;
    await admin()
      .post(`/deliveries/${d.id}/change-requests/${requestId}/decision`)
      .send({ decision: 'approve' })
      .expect(200);
    const after = await admin().get(`/settlement-reports/${schedule[0].id}`).expect(200);
    expect(after.body).toEqual(before.body);
    const now = (await admin().get(`/settlement-schedules?contractor_id=${deli.id}`).expect(200))
      .body.items;
    const current = now.find((x: { startDate: string }) => x.startDate === ago(10));
    expect(current.adjustments).toBe(-10_000);
    expect(await outstanding(deli.id)).toBe(140_000);
  });

  it('changing dates applies only to periods not closed, and is audited', async () => {
    const schedule = (
      await admin().get(`/settlement-schedules?contractor_id=${deli.id}`).expect(200)
    ).body.items;
    const closedBefore = await admin().get(`/settlement-reports/${schedule[0].id}`).expect(200);
    const touch = await admin()
      .put(`/contractors/${deli.id}/settlement-schedule`)
      .send({ periods: [{ startDate: ago(35), endDate: ago(11), kind: 'custom' }, p3()] })
      .expect(409);
    expect(touch.body.error.code).toBe('PERIOD_CLOSED');
    const gap = await admin()
      .put(`/contractors/${deli.id}/settlement-schedule`)
      .send({
        periods: [p2(), { startDate: ago(9), endDate: addDays(today(), 20), kind: 'custom' }],
      })
      .expect(400);
    expect(gap.body.error.fields.periods[0]).toContain('follow each other');
    await admin()
      .put(`/contractors/${deli.id}/settlement-schedule`)
      .send({
        periods: [
          p2(),
          { startDate: ago(10), endDate: addDays(today(), 5), kind: 'mid_month' },
          { startDate: addDays(today(), 6), endDate: addDays(today(), 30), kind: 'month_end' },
        ],
      })
      .expect(200);
    const after = await admin().get(`/settlement-reports/${schedule[0].id}`).expect(200);
    expect(after.body).toEqual(closedBefore.body);
    const audit = await auditFor(deli.id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.filter((a) => a.action === 'settlement.schedule').length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('each contractor sees only its own schedule; the admin sees both', async () => {
    await admin()
      .put(`/contractors/${w.contractor.id}/settlement-schedule`)
      .send({ periods: [{ startDate: ago(20), endDate: ago(5), kind: 'custom' }] })
      .expect(200);
    const mine = await api
      .as(deli.admin, deli.id)
      .get(`/settlement-schedules?provider_id=${w.a.id}`)
      .expect(200);
    expect(mine.body.items[0].startDate).toBe(ago(40));
    const theirs = await cafe().get(`/settlement-schedules?provider_id=${w.a.id}`).expect(200);
    expect(theirs.body.items[0].startDate).toBe(ago(20));
    await api
      .as(deli.admin, deli.id)
      .get(`/settlement-reports/${theirs.body.items[0].id}`)
      .expect(404);
    await cafe()
      .put(`/contractors/${w.contractor.id}/settlement-schedule`)
      .send({ periods: [] })
      .expect(403);
    const all = await admin().get('/finance/summary').expect(200);
    expect(
      all.body.contractors.map((c: { contractor: { name: string } }) => c.contractor.name),
    ).toEqual(['Corner Cafe', 'Green Deli']);
  });

  it('a payment dated in a closed period is refused; reversing an old payment adjusts the open period', async () => {
    const schedule = (
      await admin().get(`/settlement-schedules?contractor_id=${deli.id}`).expect(200)
    ).body.items;
    const d = (
      await admin()
        .get(`/finance/deliveries?contractor_id=${deli.id}&from=${ago(40)}&to=${today()}`)
        .expect(200)
    ).body.items[0];
    const p = await pay(40_000, api.as(deli.admin, deli.id));
    const late = await admin()
      .post(`/payments/${p.id}/approve`)
      .send({
        approvedAmount: 40_000,
        paymentDate: ago(35),
        allocations: [{ deliveryId: d.id, amount: 40_000 }],
      })
      .expect(409);
    expect(late.body.error.code).toBe('PERIOD_CLOSED');
    await admin()
      .post(`/payments/${p.id}/approve`)
      .send({
        approvedAmount: 40_000,
        paymentDate: ago(20),
        allocations: [{ deliveryId: d.id, amount: 40_000 }],
      })
      .expect(200);
    expect(await outstanding(deli.id)).toBe(100_000);
    await admin().post(`/settlement-reports/${schedule[1].id}/close`).expect(200);
    const reversed = await admin()
      .post(`/payments/${p.id}/reverse`)
      .send({ reason: 'Bounced' })
      .expect(200);
    expect(reversed.body.status).toBe('reversed');
    expect(await outstanding(deli.id)).toBe(140_000);
    const now = (await admin().get(`/settlement-schedules?contractor_id=${deli.id}`).expect(200))
      .body.items;
    // Period 2: opened at 150,000 (period 1's snapshot), 40,000 paid: closed at 110,000.
    expect(now[1]).toMatchObject({
      status: 'closed',
      openingBalance: 150_000,
      approvedPayments: 40_000,
      closingBalance: 110_000,
    });
    // The open period carries 110,000, plus -10,000 (correction) and +40,000 (reversal).
    expect(now[2]).toMatchObject({
      openingBalance: 110_000,
      adjustments: 30_000,
      closingBalance: 140_000,
    });
  });
});

/**
 * Decided 2026-12-24 (owner): a payment the seller logs counts at once. The seller edits or
 * withdraws it without the store's confirmation; the store is only told. Payments logged before
 * then (still pending, or disputed) can still be confirmed by the store, or counted by the
 * seller with an edit. A payment dated in a closed settlement period is never changed.
 */
describe('payments the bakery logs (PAY-9 to PAY-12)', () => {
  let delivery: string;
  const deliCtx = () => api.as(deli.admin, deli.id);
  const log = (amount: number, extra: Record<string, unknown> = {}) =>
    admin()
      .post('/payments/logged')
      .send({
        contractorId: w.contractor.id,
        amount,
        paymentDate: ago(2),
        note: 'Cash at the door',
        allocations: [{ deliveryId: delivery, amount }],
        ...extra,
      });
  /** What the store's admins were told about one payment, oldest first. */
  const told = (paymentId: string) =>
    asOwner({ organizationId: w.contractor.id, userId: w.contractor.admin.userId }, (tx) =>
      tx.notification.findMany({
        where: { userId: w.contractor.admin.userId, type: 'payment.logged' },
        orderBy: { createdAt: 'asc' },
      }),
    ).then((rows) =>
      rows
        .map((n) => n.payload as Record<string, unknown>)
        .filter((n) => n.paymentId === paymentId),
    );
  /** A payment logged before 2026-12-24, still waiting for the store. */
  const legacy = async (amount: number) => {
    const id = await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, async (tx) => {
      const row = await tx.payment.create({
        data: {
          organizationId: w.a.id,
          contractorOrgId: w.contractor.id,
          origin: 'provider',
          submittedById: w.a.admin.userId,
          submittedAmount: amount,
          paymentDate: new Date(`${ago(2)}T00:00:00Z`),
        },
      });
      await tx.paymentAllocation.create({
        data: {
          organizationId: w.a.id,
          contractorOrgId: w.contractor.id,
          paymentId: row.id,
          deliveryId: delivery,
          amount,
          createdById: w.a.admin.userId,
        },
      });
      return row.id;
    });
    return id;
  };

  it('a logged payment counts at once, with no proof, and the store is only told', async () => {
    delivery = (await deliver(w.contractor.id, ago(3), 100, 100)).id;
    const before = await outstanding();
    const res = await log(60_000).expect(201);
    expect(res.body).toMatchObject({
      origin: 'provider',
      status: 'approved',
      submittedAmount: 60_000,
      approvedAmount: 60_000,
      paymentDate: ago(2),
      proofUrl: null,
      note: 'Cash at the door',
      allocations: [{ deliveryId: delivery, amount: 60_000 }],
    });
    expect(await outstanding()).toBe(before - 60_000);
    expect(await told(res.body.id)).toEqual([
      expect.objectContaining({ amount: 60_000, paymentDate: ago(2) }),
    ]);
    // Nothing is left for the store to confirm or dispute.
    await cafe().post(`/payments/${res.body.id}/confirm`).expect(409);
    await cafe().post(`/payments/${res.body.id}/dispute`).send({ reason: 'No' }).expect(409);
    const audit = await auditFor(res.body.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual(['payment.log']);
    expect(audit[0]?.after).toMatchObject({ status: 'approved', amount: 60_000 });

    // The bakery changes it without asking; it counts at the new amount and the store is told.
    const edited = await admin()
      .put(`/payments/${res.body.id}/logged`)
      .send({
        amount: 70_000,
        paymentDate: ago(1),
        allocations: [{ deliveryId: delivery, amount: 70_000 }],
      })
      .expect(200);
    expect(edited.body).toMatchObject({
      status: 'approved',
      submittedAmount: 70_000,
      approvedAmount: 70_000,
      paymentDate: ago(1),
      note: null,
    });
    expect(await outstanding()).toBe(before - 70_000);
    const deliveries = await admin()
      .get(`/finance/deliveries?contractor_id=${w.contractor.id}&from=${ago(3)}&to=${ago(3)}`)
      .expect(200);
    expect(deliveries.body.items.find((d: { id: string }) => d.id === delivery)).toMatchObject({
      paidValue: 70_000,
      remainingValue: 30_000,
    });
    expect((await told(res.body.id)).at(-1)).toMatchObject({
      edited: true,
      was: 60_000,
      amount: 70_000,
    });
    const editAudit = (
      await auditFor(res.body.id, { organizationId: w.a.id, userId: w.a.admin.userId })
    ).find((a) => a.action === 'payment.edit');
    expect(editAudit?.before).toMatchObject({
      status: 'approved',
      amount: 60_000,
      paymentDate: ago(2),
    });
    expect(editAudit?.after).toMatchObject({ status: 'approved', amount: 70_000 });

    // Still refused: more than the delivery is worth, someone else's store, a store, an employee.
    await admin()
      .put(`/payments/${res.body.id}/logged`)
      .send({
        amount: 1_000_000,
        paymentDate: ago(1),
        allocations: [{ deliveryId: delivery, amount: 1_000_000 }],
      })
      .expect(400);
    const body = {
      amount: 1_000,
      paymentDate: ago(1),
      allocations: [{ deliveryId: delivery, amount: 1_000 }],
    };
    await cafe().put(`/payments/${res.body.id}/logged`).send(body).expect(403);
    await api
      .as(w.a.employee, w.a.id)
      .put(`/payments/${res.body.id}/logged`)
      .send(body)
      .expect(403);
    await api.as(w.b.admin, w.b.id).put(`/payments/${res.body.id}/logged`).send(body).expect(404);
    await deliCtx().post(`/payments/${res.body.id}/withdraw`).expect(403);

    // The bakery withdraws it; it stops counting and the store is told.
    const gone = await admin().post(`/payments/${res.body.id}/withdraw`).expect(200);
    expect(gone.body.status).toBe('cancelled');
    expect(await outstanding()).toBe(before);
    expect((await told(res.body.id)).at(-1)).toMatchObject({ withdrawn: true, amount: 70_000 });
    await admin().post(`/payments/${res.body.id}/withdraw`).expect(409);
    const actions = (
      await auditFor(res.body.id, { organizationId: w.a.id, userId: w.a.admin.userId })
    ).map((a) => a.action);
    expect(actions).toEqual(['payment.log', 'payment.edit', 'payment.cancel']);
  });

  it('a payment logged before the change can still be confirmed, or counted by the bakery', async () => {
    const before = await outstanding();
    const waiting = await legacy(10_000);
    expect(await outstanding()).toBe(before);
    const confirmed = await cafe().post(`/payments/${waiting}/confirm`).expect(200);
    expect(confirmed.body).toMatchObject({ status: 'approved', approvedAmount: 10_000 });
    expect(await outstanding()).toBe(before - 10_000);

    // A disputed one changes nothing until the bakery saves it; then it counts.
    const disputedId = await legacy(5_000);
    const disputed = await cafe()
      .post(`/payments/${disputedId}/dispute`)
      .send({ reason: 'We paid 6,000' })
      .expect(200);
    expect(disputed.body).toMatchObject({ status: 'rejected', rejectionReason: 'We paid 6,000' });
    expect(await outstanding()).toBe(before - 10_000);
    const counted = await admin()
      .put(`/payments/${disputedId}/logged`)
      .send({
        amount: 6_000,
        paymentDate: ago(1),
        allocations: [{ deliveryId: delivery, amount: 6_000 }],
      })
      .expect(200);
    expect(counted.body).toMatchObject({
      status: 'approved',
      approvedAmount: 6_000,
      rejectionReason: null,
    });
    expect(await outstanding()).toBe(before - 16_000);
    const actions = (
      await auditFor(disputedId, { organizationId: w.a.id, userId: w.a.admin.userId })
    ).map((a) => a.action);
    expect(actions).toEqual(['payment.dispute', 'payment.edit']);
  });

  it('never changes a payment dated in a closed settlement period', async () => {
    // Green Deli's first period (40 to 29 days ago) was closed in the settlement tests.
    const old = (
      await admin()
        .get(`/finance/deliveries?contractor_id=${deli.id}&from=${ago(35)}&to=${ago(35)}`)
        .expect(200)
    ).body.items[0].id as string;
    const split = [{ deliveryId: old, amount: 1_000 }];
    const id = await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, async (tx) => {
      const row = await tx.payment.create({
        data: {
          organizationId: w.a.id,
          contractorOrgId: deli.id,
          origin: 'provider',
          status: 'approved',
          submittedById: w.a.admin.userId,
          submittedAmount: 1_000,
          approvedAmount: 1_000,
          paymentDate: new Date(`${ago(35)}T00:00:00Z`),
        },
      });
      return row.id;
    });
    const edit = await admin()
      .put(`/payments/${id}/logged`)
      .send({ amount: 1_000, paymentDate: ago(1), allocations: split })
      .expect(409);
    expect(edit.body.error.code).toBe('PERIOD_CLOSED');
    expect((await admin().post(`/payments/${id}/withdraw`).expect(409)).body.error.code).toBe(
      'PERIOD_CLOSED',
    );
    // A new date may not be in a closed period either.
    const open = (
      await admin()
        .post('/payments/logged')
        .send({ contractorId: deli.id, amount: 1_000, paymentDate: ago(35), allocations: split })
        .expect(409)
    ).body;
    expect(open.error.code).toBe('PERIOD_CLOSED');
  });

  it('refuses a future date, too much on a delivery, and contractors logging', async () => {
    const future = await log(1_000, { paymentDate: addDays(today(), 1) }).expect(400);
    expect(future.body.error.fields.paymentDate).toBeDefined();
    await log(1_000_000).expect(400);
    await cafe()
      .post('/payments/logged')
      .send({
        contractorId: w.contractor.id,
        amount: 1_000,
        paymentDate: ago(1),
        allocations: [{ deliveryId: delivery, amount: 1_000 }],
      })
      .expect(403);
    await api
      .as(w.a.employee, w.a.id)
      .post('/payments/logged')
      .send({
        contractorId: w.contractor.id,
        amount: 1_000,
        paymentDate: ago(1),
        allocations: [{ deliveryId: delivery, amount: 1_000 }],
      })
      .expect(403);
  });
});
