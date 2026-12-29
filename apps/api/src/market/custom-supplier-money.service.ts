import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { Prisma } from '../generated/prisma/client';
import { CONTENT_TYPES, newKey, sniffProof } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import {
  type LogSupplierPaymentInput,
  type StartMoneyInput,
  type SupplierMoneyQuery,
  type UpdateSupplierPaymentInput,
} from './custom-supplier-money.schemas';

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

/** What an attached picture or PDF is, from its bytes; anything else is refused. */
export function receiptType(file: Express.Multer.File, field = 'proof') {
  const ext = sniffProof(file.buffer);
  if (!ext) throw Errors.validation({ [field]: ['Use a picture (JPEG, PNG, WebP) or a PDF.'] });
  return ext;
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

type PaymentRow = {
  id: string;
  amount: number;
  paidOn: Date;
  method: string;
  note: string | null;
  proofKey: string | null;
  removedAt: Date | null;
  version: number;
};

/** One order taken into stock and what it counts for. */
interface OrderSum {
  id: string;
  supplierId: string;
  number: number;
  receivedOn: string;
  amount: number;
  unpricedLines: number;
}

type Store = Pick<OrgContext, 'organizationId'>;

/**
 * Decided 2026-12-29 (owner, issue 167): the store keeps what it owes a Manual supplier. Nobody is
 * on the other side, so it is the store's own record: a payment counts as soon as it is logged.
 *
 *   owed = opening balance + orders taken into stock − payments, from the day keeping started
 *
 * An order counts on the day it was taken into stock, for the pieces that really came at the
 * line's price; one never taken in adds nothing. Until a store says from which day to keep it and
 * what it owed then, nothing is worked out, so old orders that were paid long ago never show as a
 * debt. Admins only (not Managers); every change is audited and nothing is deleted.
 */
@Injectable()
export class CustomSupplierMoneyService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** What the store owes each Manual supplier it keeps this for; the others have `owed: null`. */
  balances(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const suppliers = await tx.customSupplier.findMany({
        where: { organizationId: org.organizationId },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          moneyFrom: true,
          openingBalance: true,
          archivedAt: true,
        },
      });
      const orders = await this.orderSums(tx, org);
      const paid = await this.paidSums(tx, org);
      return {
        items: suppliers.map((s) => {
          const mine = orders.filter((o) => o.supplierId === s.id);
          const received = mine.reduce((n, o) => n + o.amount, 0);
          return {
            supplierId: s.id,
            name: s.name,
            archived: s.archivedAt !== null,
            startedOn: s.moneyFrom ? iso(s.moneyFrom) : null,
            owed: s.moneyFrom ? s.openingBalance + received - (paid.get(s.id) ?? 0) : null,
            unpricedLines: mine.reduce((n, o) => n + o.unpricedLines, 0),
          };
        }),
      };
    });
  }

  /** What is owed one supplier now; null when the store does not keep it (for its reminder to pay). */
  async owed(tx: Tx, organizationId: string, id: string): Promise<number | null> {
    const org = { organizationId };
    const s = await this.supplier(tx, org, id);
    if (!s.moneyFrom) return null;
    const received = (await this.orderSums(tx, org, id)).reduce((n, o) => n + o.amount, 0);
    return s.openingBalance + received - ((await this.paidSums(tx, org)).get(id) ?? 0);
  }

  /**
   * What was owed at the end of a day, by the store's own record; null when it kept none then.
   */
  async countAt(tx: Tx, org: Store, id: string, asOf: string): Promise<number | null> {
    const s = await this.supplier(tx, org, id);
    // The evening before keeping started is the starting balance itself.
    if (!s.moneyFrom || addDays(asOf, 1) < iso(s.moneyFrom)) return null;
    const received = (await this.orderSums(tx, org, id))
      .filter((o) => o.receivedOn <= asOf)
      .reduce((n, o) => n + o.amount, 0);
    const paid = await tx.customSupplierPayment.aggregate({
      where: {
        organizationId: org.organizationId,
        supplierId: id,
        removedAt: null,
        paidOn: { gte: s.moneyFrom, lte: day(asOf) },
      },
      _sum: { amount: true },
    });
    return s.openingBalance + received - (paid._sum.amount ?? 0);
  }

  /**
   * Decided 2026-12-29 (owner, issue 167): the store and the supplier confirmed one amount for the
   * end of a day. The store's record starts from it the next morning, unless it already comes to
   * that amount. Orders and payments stay; the ones before that day no longer count twice.
   */
  async startFromAgreed(
    tx: Tx,
    user: AuthUser,
    organizationId: string,
    id: string,
    agreed: { asOf: string; amount: number },
  ): Promise<void> {
    const org = { organizationId };
    if ((await this.countAt(tx, org, id, agreed.asOf)) === agreed.amount) return;
    const before = await this.supplier(tx, org, id);
    const startedOn = addDays(agreed.asOf, 1);
    await tx.customSupplier.updateMany({
      where: { id, organizationId },
      data: {
        moneyFrom: day(startedOn),
        openingBalance: agreed.amount,
        version: { increment: 1 },
      },
    });
    await this.audit.record(tx, {
      organizationId,
      actor: actorFor(user),
      action: 'custom_supplier.money_start',
      entity: 'custom_supplier',
      entityId: id,
      before: {
        startedOn: before.moneyFrom ? iso(before.moneyFrom) : null,
        openingBalance: before.openingBalance,
      },
      after: { startedOn, openingBalance: agreed.amount, agreedByBothSides: true },
    });
  }

  /** One supplier's money: the totals since keeping started, and what happened in a range of days. */
  async finance(user: AuthUser, org: OrgContext, id: string, q: SupplierMoneyQuery) {
    const r = await this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.supplier(tx, org, id);
      const today = localDate(await this.timezone(tx, org));
      const to = q.to ?? today;
      const from = q.from ?? addDays(to, -89);
      const startedOn = s.moneyFrom ? iso(s.moneyFrom) : null;
      const orders = await this.orderSums(tx, org, id);
      const payments = s.moneyFrom
        ? await tx.customSupplierPayment.findMany({
            where: { organizationId: org.organizationId, supplierId: id },
            orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
          })
        : [];
      return { s, from, to, startedOn, orders, payments };
    });
    const { s, from, to, startedOn, orders } = r;
    const within = (d: string) => d >= from && d <= to;
    const counting = r.payments.filter((p) => !p.removedAt && iso(p.paidOn) >= startedOn!);
    const received = orders.reduce((n, o) => n + o.amount, 0);
    const paid = counting.reduce((n, p) => n + p.amount, 0);
    const shownOrders = orders.filter((o) => within(o.receivedOn));
    const shownPayments = r.payments.filter((p) => within(iso(p.paidOn)));
    const entries = [
      ...shownOrders.map((o) => ({
        kind: 'order' as const,
        id: o.id,
        date: o.receivedOn,
        amount: o.amount,
        number: o.number,
        unpricedLines: o.unpricedLines,
      })),
      ...(await Promise.all(
        shownPayments.map(async (p) => ({
          kind: 'payment' as const,
          date: iso(p.paidOn),
          ...(await this.shown(p)),
          // Paid before the day keeping started: kept, but not part of what is owed.
          counts: !p.removedAt && iso(p.paidOn) >= startedOn!,
        })),
      )),
    ].sort((a, b) => b.date.localeCompare(a.date));
    return {
      supplierId: id,
      name: s.name,
      startedOn,
      openingBalance: startedOn ? s.openingBalance : 0,
      received,
      paid,
      owed: startedOn ? s.openingBalance + received - paid : null,
      unpricedLines: orders.reduce((n, o) => n + o.unpricedLines, 0),
      from,
      to,
      period: {
        received: shownOrders.reduce((n, o) => n + o.amount, 0),
        paid: counting.filter((p) => within(iso(p.paidOn))).reduce((n, p) => n + p.amount, 0),
      },
      entries,
      version: s.version,
    };
  }

  /** The day keeping starts and what was owed that morning; it can be changed later. */
  async start(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: StartMoneyInput,
  ) {
    await this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.supplier(tx, org, id);
      if (input.startedOn > localDate(await this.timezone(tx, org)))
        throw Errors.validation({ startedOn: ['Pick today or an earlier day.'] });
      const result = await tx.customSupplier.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          moneyFrom: day(input.startedOn),
          openingBalance: input.openingBalance,
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier.money_start',
        entity: 'custom_supplier',
        entityId: id,
        before: {
          startedOn: before.moneyFrom ? iso(before.moneyFrom) : null,
          openingBalance: before.openingBalance,
        },
        after: { ...input },
      });
    });
    return this.finance(user, org, id, {});
  }

  /** A payment the store made, today or on an earlier day. The same Idempotency-Key logs it once. */
  async log(
    user: AuthUser,
    org: OrgContext,
    id: string,
    input: LogSupplierPaymentInput,
    file: Express.Multer.File | undefined,
    idempotencyKey: string | undefined,
  ) {
    if (idempotencyKey !== undefined && !/^[\w.:-]{8,100}$/.test(idempotencyKey))
      throw Errors.validation({ 'Idempotency-Key': ['Use 8 to 100 letters, digits or - _ . :'] });
    const ext = file ? receiptType(file) : null;
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.supplier(tx, org, id);
      if (idempotencyKey) {
        // One at a time per key, so two sends at once still make one payment.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${org.organizationId}:supplier-payment:${idempotencyKey}`}, 0))`;
        const known = await tx.customSupplierPayment.findFirst({
          where: { organizationId: org.organizationId, idempotencyKey },
        });
        if (known) {
          const same =
            known.supplierId === id &&
            known.amount === input.amount &&
            iso(known.paidOn) === input.paidOn;
          if (!same)
            throw Errors.conflict(
              'IDEMPOTENCY_KEY_USED',
              'This key was already used for a different payment.',
            );
          return known;
        }
      }
      await this.assertPaidOn(tx, org, s, input.paidOn);
      let proofKey: string | null = null;
      if (file && ext) {
        proofKey = newKey(org.organizationId, 'payment', ext);
        await this.storage.put(proofKey, file.buffer, CONTENT_TYPES[ext]);
      }
      const p = await tx.customSupplierPayment.create({
        data: {
          organizationId: org.organizationId,
          supplierId: id,
          amount: input.amount,
          paidOn: day(input.paidOn),
          method: input.method,
          note: input.note || null,
          proofKey,
          idempotencyKey: idempotencyKey ?? null,
          createdById: user.userId,
        },
      });
      await this.record(tx, user, org, 'log', p.id, null, p);
      return p;
    });
    return this.shown(row);
  }

  async update(
    user: AuthUser,
    org: OrgContext,
    id: string,
    paymentId: string,
    version: number,
    input: UpdateSupplierPaymentInput,
  ) {
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.supplier(tx, org, id);
      const before = await this.payment(tx, org, id, paymentId);
      if (before.removedAt)
        throw Errors.conflict('PAYMENT_REMOVED', 'Put this payment back before changing it.');
      if (input.paidOn !== undefined) await this.assertPaidOn(tx, org, s, input.paidOn);
      const after = await this.change(tx, org, paymentId, version, {
        ...(input.amount !== undefined ? { amount: input.amount } : {}),
        ...(input.paidOn !== undefined ? { paidOn: day(input.paidOn) } : {}),
        ...(input.method !== undefined ? { method: input.method } : {}),
        ...(input.note !== undefined ? { note: input.note || null } : {}),
      });
      await this.record(tx, user, org, 'update', paymentId, before, after);
      return after;
    });
    return this.shown(row);
  }

  /** Adds the receipt, or a new one in its place; the old file is kept in storage. */
  async setProof(
    user: AuthUser,
    org: OrgContext,
    id: string,
    paymentId: string,
    file: Express.Multer.File | undefined,
  ) {
    if (!file) throw Errors.validation({ proof: ['Attach the receipt.'] });
    const ext = receiptType(file);
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.payment(tx, org, id, paymentId);
      const proofKey = newKey(org.organizationId, 'payment', ext);
      await this.storage.put(proofKey, file.buffer, CONTENT_TYPES[ext]);
      const after = await this.change(tx, org, paymentId, before.version, { proofKey });
      await this.record(tx, user, org, 'proof', paymentId, before, after);
      return after;
    });
    return this.shown(row);
  }

  /** A payment logged by mistake: it stays in the list, marked, and no longer counts. */
  async setRemoved(
    user: AuthUser,
    org: OrgContext,
    id: string,
    paymentId: string,
    version: number,
    removed: boolean,
  ) {
    const row = await this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.payment(tx, org, id, paymentId);
      if ((before.removedAt !== null) === removed)
        throw Errors.conflict(
          removed ? 'PAYMENT_REMOVED' : 'PAYMENT_NOT_REMOVED',
          removed ? 'This payment was already removed.' : 'This payment is not removed.',
        );
      const after = await this.change(tx, org, paymentId, version, {
        removedAt: removed ? new Date() : null,
      });
      await this.record(tx, user, org, removed ? 'remove' : 'restore', paymentId, before, after);
      return after;
    });
    return this.shown(row);
  }

  private async shown(p: PaymentRow) {
    return {
      ...this.view(p),
      proofUrl: p.proofKey ? await this.storage.signedUrl(p.proofKey) : null,
      version: p.version,
    };
  }

  private view(p: PaymentRow) {
    return {
      id: p.id,
      amount: p.amount,
      paidOn: iso(p.paidOn),
      method: p.method as 'transfer' | 'cash' | 'card' | 'other',
      note: p.note,
      removed: p.removedAt !== null,
    };
  }

  private async record(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    what: 'log' | 'update' | 'proof' | 'remove' | 'restore',
    id: string,
    before: PaymentRow | null,
    after: PaymentRow,
  ) {
    const kept = (p: PaymentRow) => ({ ...this.view(p), receipt: p.proofKey !== null });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: `custom_supplier_payment.${what}`,
      entity: 'custom_supplier_payment',
      entityId: id,
      ...(before ? { before: kept(before) } : {}),
      after: kept(after),
    });
  }

  private async change(
    tx: Tx,
    org: OrgContext,
    id: string,
    version: number,
    data: Prisma.CustomSupplierPaymentUncheckedUpdateManyInput,
  ) {
    const result = await tx.customSupplierPayment.updateMany({
      where: { id, organizationId: org.organizationId, version },
      data: { ...data, version: { increment: 1 } },
    });
    if (result.count === 0) throw Errors.versionConflict();
    return tx.customSupplierPayment.findUniqueOrThrow({ where: { id } });
  }

  private async assertPaidOn(
    tx: Tx,
    org: OrgContext,
    s: { moneyFrom: Date | null },
    paidOn: string,
  ) {
    if (!s.moneyFrom)
      throw Errors.unprocessable(
        'MONEY_NOT_STARTED',
        'Set the starting balance with this supplier first.',
      );
    if (paidOn > localDate(await this.timezone(tx, org)))
      throw Errors.validation({ paidOn: ['Pick today or an earlier day.'] });
    if (paidOn < iso(s.moneyFrom))
      throw Errors.validation({
        paidOn: [`This is before ${iso(s.moneyFrom)}, the day of the starting balance.`],
      });
  }

  /** Orders taken into stock since keeping started, each with what it counts for. */
  private async orderSums(tx: Tx, org: Store, supplierId?: string): Promise<OrderSum[]> {
    const tz = await this.timezone(tx, org);
    const rows = await tx.$queryRaw<
      {
        id: string;
        supplier_id: string;
        number: number;
        received_on: string;
        amount: bigint;
        unpriced: bigint;
      }[]
    >`
      SELECT o.id, o.supplier_id, o.number,
        to_char((o.received_at AT TIME ZONE ${tz})::date, 'YYYY-MM-DD') AS received_on,
        COALESCE(SUM(ROUND(
          COALESCE(l.supplier_price, l.price, 0)::numeric
          * COALESCE(l.billed_pieces, l.received_pieces, 0) / l.units_per_box
        )), 0)::bigint AS amount,
        COUNT(*) FILTER (
          WHERE COALESCE(l.supplier_price, l.price) IS NULL
            AND COALESCE(l.billed_pieces, l.received_pieces, 0) > 0
        ) AS unpriced
      FROM custom_supplier_orders o
      JOIN custom_suppliers s ON s.id = o.supplier_id AND s.organization_id = o.organization_id
      JOIN custom_supplier_order_lines l
        ON l.order_id = o.id AND l.organization_id = o.organization_id
      WHERE o.organization_id = ${org.organizationId}::uuid
        AND o.status = 'received'
        AND s.money_from IS NOT NULL
        AND (o.received_at AT TIME ZONE ${tz})::date >= s.money_from
        ${supplierId ? Prisma.sql`AND o.supplier_id = ${supplierId}::uuid` : Prisma.empty}
      GROUP BY o.id
      ORDER BY o.received_at DESC`;
    return rows.map((r) => ({
      id: r.id,
      supplierId: r.supplier_id,
      number: r.number,
      receivedOn: r.received_on,
      amount: Number(r.amount),
      unpricedLines: Number(r.unpriced),
    }));
  }

  private async paidSums(tx: Tx, org: Store): Promise<Map<string, number>> {
    const rows = await tx.$queryRaw<{ supplier_id: string; paid: bigint }[]>`
      SELECT p.supplier_id, SUM(p.amount)::bigint AS paid
      FROM custom_supplier_payments p
      JOIN custom_suppliers s ON s.id = p.supplier_id AND s.organization_id = p.organization_id
      WHERE p.organization_id = ${org.organizationId}::uuid
        AND p.removed_at IS NULL AND p.paid_on >= s.money_from
      GROUP BY p.supplier_id`;
    return new Map(rows.map((r) => [r.supplier_id, Number(r.paid)]));
  }

  private async timezone(tx: Tx, org: Store): Promise<string> {
    const o = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { timezone: true },
    });
    return o.timezone;
  }

  private async supplier(tx: Tx, org: Store, id: string) {
    const s = await tx.customSupplier.findFirst({
      where: { id, organizationId: org.organizationId },
      select: { id: true, name: true, moneyFrom: true, openingBalance: true, version: true },
    });
    if (!s) throw Errors.notFound('Supplier');
    return s;
  }

  private async payment(tx: Tx, org: OrgContext, supplierId: string, id: string) {
    const p = await tx.customSupplierPayment.findFirst({
      where: { id, supplierId, organizationId: org.organizationId },
    });
    if (!p) throw Errors.notFound('Payment');
    return p;
  }
}
