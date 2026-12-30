import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import {
  addDays,
  localDate,
  localTime,
  weekdayIn,
  weekdayOfDate,
  zonedToUtc,
} from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { FinanceService } from '../finance/finance.service';
import { type Prisma, type SupplierReminder } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { CustomSupplierMoneyService } from './custom-supplier-money.service';
import { type SaveSupplierRemindersInput, type SupplierKind } from './supplier-reminders.schemas';
import { USUAL_LOOKBACK_DAYS } from './usual-order';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

interface Supplier {
  kind: SupplierKind;
  id: string;
  name: string;
}
/** The delivery statuses that carry a value (F-001). */
const DELIVERED = ['completed', 'confirmed', 'change_requested'] as const;

/**
 * Decided 2026-12-29 (owner, issue 167): a store's own reminders about one supplier, the same for
 * Manual and connected ones. Nothing is ordered or paid; each one only tells the store.
 * - Order: on the chosen weekdays, unless an order to that supplier was already placed that day.
 *   The notice opens the Order page, where the usual amounts wait to be checked.
 * - Pay: on a day of the month, only when something is owed.
 * - Tax invoice: on a day of the month, only when goods came or money was paid last month and no
 *   tax invoice dated last month is filed.
 * A day a month does not have (31 in a short month) means its last day. Each goes out at most once
 * a day. Only admins set them, because two are about money; a Manager gets the order one too.
 */
@Injectable()
export class SupplierRemindersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly money: CustomSupplierMoneyService,
    private readonly finance: FinanceService,
  ) {}

  get(user: AuthUser, org: OrgContext, kind: SupplierKind, supplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.supplier(tx, org.organizationId, kind, supplierId);
      return this.present(tx, org.organizationId, s, await this.row(tx, org.organizationId, s));
    });
  }

  save(
    user: AuthUser,
    org: OrgContext,
    kind: SupplierKind,
    supplierId: string,
    input: SaveSupplierRemindersInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const organizationId = org.organizationId;
      const s = await this.supplier(tx, organizationId, kind, supplierId);
      const before = await this.row(tx, organizationId, s);
      if ((before?.version ?? 0) !== input.version) throw Errors.versionConflict();
      const data = {
        time: input.time,
        orderOn: input.order.on,
        orderWeekdays: [...new Set(input.order.weekdays)].sort(),
        payOn: input.pay.on,
        payDay: input.pay.day,
        taxOn: input.taxInvoice.on,
        taxDay: input.taxInvoice.day,
        updatedById: user.userId,
      };
      if (before) {
        const r = await tx.supplierReminder.updateMany({
          where: { id: before.id, version: input.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (r.count !== 1) throw Errors.versionConflict();
      } else {
        const r = await tx.supplierReminder.createMany({
          data: [{ ...data, organizationId, ...this.key(s) }],
          skipDuplicates: true,
        });
        if (r.count !== 1) throw Errors.versionConflict();
      }
      const after = (await this.row(tx, organizationId, s))!;
      await this.audit.record(tx, {
        organizationId,
        actor: actorFor(user),
        action: 'supplier_reminders.save',
        entity: 'supplier_reminder',
        entityId: after.id,
        before: before ? kept(before) : null,
        after: { supplierKind: kind, supplierId, ...kept(after) },
      });
      return this.present(tx, organizationId, s, after);
    });
  }

  // ------------------------------------------------------------------ the job

  /** Every 5 minutes: the reminders whose day and time have come, each once a day. */
  async runDue(now = new Date()): Promise<number> {
    const stores = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: 'contractor' },
        select: { id: true, timezone: true },
      }),
    );
    let sent = 0;
    for (const o of stores) {
      const tz = o.timezone ?? 'Asia/Seoul';
      // Organizations are only readable with a user set, and the notices name the supplier.
      sent += await this.db.run({ organizationId: o.id, userId: SYSTEM_USER }, (tx) =>
        this.runStore(tx, o.id, tz, now),
      );
    }
    return sent;
  }

  private async runStore(tx: Tx, storeId: string, tz: string, now: Date): Promise<number> {
    const today = localDate(tz, now);
    const time = localTime(tz, now);
    const weekday = weekdayIn(tz, now);
    const dayNo = Number(today.slice(8));
    const lastDay = Number(addDays(nextMonth(today), -1).slice(8));
    const isDay = (n: number) => dayNo === Math.min(n, lastDay);
    const notToday = (d: Date | null) => !d || d < day(today);
    const rows = await tx.supplierReminder.findMany({
      where: {
        organizationId: storeId,
        time: { lte: time },
        OR: [{ orderOn: true }, { payOn: true }, { taxOn: true }],
      },
    });
    let sent = 0;
    for (const r of rows) {
      const order = r.orderOn && r.orderWeekdays.includes(weekday) && notToday(r.orderSentOn);
      const pay = r.payOn && isDay(r.payDay) && notToday(r.paySentOn);
      const tax = r.taxOn && isDay(r.taxDay) && notToday(r.taxSentOn);
      if (!order && !pay && !tax) continue;
      const s = await this.active(tx, storeId, r);
      if (!s) continue;
      const about = { supplierKind: s.kind, supplierId: s.id, supplierName: s.name };
      if (
        order &&
        !(await this.orderedToday(tx, storeId, s, zonedToUtc(today, '00:00', tz))) &&
        (await this.claim(tx, r.id, 'orderSentOn', today))
      ) {
        await this.tell(tx, storeId, 'order.reminder', today, about);
        sent++;
      }
      if (pay) {
        const due =
          s.kind === 'manual'
            ? await this.money.owed(tx, storeId, s.id)
            : await this.finance.owed(tx, s.id, storeId);
        if (due && due > 0 && (await this.claim(tx, r.id, 'paySentOn', today))) {
          await this.tell(tx, storeId, 'payment.own_reminder', today, { ...about, due });
          sent++;
        }
      }
      if (tax) {
        const from = previousMonth(today);
        const range = { gte: day(from), lt: day(`${today.slice(0, 7)}-01`) };
        if (
          (await this.taxInvoiceMissing(tx, storeId, s, range, tz)) &&
          (await this.claim(tx, r.id, 'taxSentOn', today))
        ) {
          await this.tell(tx, storeId, 'payment.tax_invoice_missing', today, {
            ...about,
            month: from.slice(0, 7),
          });
          sent++;
        }
      }
    }
    return sent;
  }

  /** Marked before sending, so two API instances never send the same one twice. */
  private async claim(
    tx: Tx,
    id: string,
    field: 'orderSentOn' | 'paySentOn' | 'taxSentOn',
    today: string,
  ): Promise<boolean> {
    const r = await tx.supplierReminder.updateMany({
      where: { id, OR: [{ [field]: null }, { [field]: { lt: day(today) } }] },
      data: { [field]: day(today) },
    });
    return r.count === 1;
  }

  private async orderedToday(
    tx: Tx,
    storeId: string,
    s: Supplier,
    midnight: Date,
  ): Promise<boolean> {
    const where = { createdAt: { gte: midnight }, status: { not: 'cancelled' as const } };
    const o =
      s.kind === 'manual'
        ? await tx.customSupplierOrder.findFirst({
            where: { ...where, organizationId: storeId, supplierId: s.id },
            select: { id: true },
          })
        : await tx.order.findFirst({
            where: { ...where, organizationId: s.id, contractorOrgId: storeId },
            select: { id: true },
          });
    return o !== null;
  }

  private async taxInvoiceMissing(
    tx: Tx,
    storeId: string,
    s: Supplier,
    range: { gte: Date; lt: Date },
    tz: string,
  ): Promise<boolean> {
    const filed = await tx.supplierTaxInvoice.findFirst({
      where: { organizationId: storeId, ...this.key(s), removedAt: null, issuedOn: range },
      select: { id: true },
    });
    if (filed) return false;
    if (s.kind === 'connected') {
      const pair = { organizationId: s.id, contractorOrgId: storeId };
      const came = await tx.delivery.findFirst({
        where: { ...pair, status: { in: [...DELIVERED] }, deliveryDate: range },
        select: { id: true },
      });
      if (came) return true;
      const paid = await tx.payment.findFirst({
        where: { ...pair, status: 'approved', paymentDate: range },
        select: { id: true },
      });
      return paid !== null;
    }
    const at = (d: Date) => zonedToUtc(d.toISOString().slice(0, 10), '00:00', tz);
    const own = { organizationId: storeId, supplierId: s.id };
    const came = await tx.customSupplierOrder.findFirst({
      where: {
        ...own,
        status: 'received',
        receivedAt: { gte: at(range.gte), lt: at(range.lt) },
      },
      select: { id: true },
    });
    if (came) return true;
    const paid = await tx.customSupplierPayment.findFirst({
      where: { ...own, removedAt: null, paidOn: range },
      select: { id: true },
    });
    return paid !== null;
  }

  private async tell(
    tx: Tx,
    storeId: string,
    type: 'order.reminder' | 'payment.own_reminder' | 'payment.tax_invoice_missing',
    today: string,
    payload: Prisma.InputJsonObject,
  ) {
    // Money is for admins; ordering is a Manager's work too (decided 2026-12-26).
    const userIds =
      type === 'order.reminder'
        ? await this.notifications.adminsAndManagers(tx, storeId)
        : await this.notifications.admins(tx, storeId);
    await this.notifications.notify(tx, {
      organizationId: storeId,
      userIds,
      type,
      payload,
      dedupeKey: `${type}:${String(payload.supplierId)}:${today}`,
    });
  }

  // ------------------------------------------------------------------ suppliers

  private key(s: { kind: SupplierKind; id: string }) {
    return s.kind === 'manual'
      ? { customSupplierId: s.id, supplierOrgId: null }
      : { customSupplierId: null, supplierOrgId: s.id };
  }

  private row(tx: Tx, organizationId: string, s: Supplier) {
    return tx.supplierReminder.findFirst({ where: { organizationId, ...this.key(s) } });
  }

  /** The supplier a reminder is about, while the store still buys there. */
  private async active(tx: Tx, storeId: string, r: SupplierReminder): Promise<Supplier | null> {
    if (r.customSupplierId) {
      const s = await tx.customSupplier.findFirst({
        where: { id: r.customSupplierId, organizationId: storeId, archivedAt: null },
        select: { id: true, name: true },
      });
      return s && { kind: 'manual', ...s };
    }
    const l = await tx.contractorLink.findFirst({
      where: { organizationId: r.supplierOrgId!, contractorOrgId: storeId, status: 'approved' },
      select: { bakery: { select: { id: true, name: true } } },
    });
    return l && { kind: 'connected', ...l.bakery };
  }

  private async supplier(
    tx: Tx,
    storeId: string,
    kind: SupplierKind,
    id: string,
  ): Promise<Supplier> {
    if (kind === 'manual') {
      const s = await tx.customSupplier.findFirst({
        where: { id, organizationId: storeId },
        select: { id: true, name: true },
      });
      if (!s) throw Errors.notFound('Supplier');
      return { kind, ...s };
    }
    const l = await tx.contractorLink.findFirst({
      where: { organizationId: id, contractorOrgId: storeId, status: 'approved' },
      select: { bakery: { select: { id: true, name: true } } },
    });
    if (!l) throw Errors.notFound('Supplier');
    return { kind, ...l.bakery };
  }

  private async present(tx: Tx, storeId: string, s: Supplier, r: SupplierReminder | null) {
    return {
      supplierKind: s.kind,
      supplierId: s.id,
      version: r?.version ?? 0,
      time: r?.time ?? '09:00',
      order: { on: r?.orderOn ?? false, weekdays: r?.orderWeekdays ?? [] },
      pay: { on: r?.payOn ?? false, day: r?.payDay ?? 25 },
      taxInvoice: { on: r?.taxOn ?? false, day: r?.taxDay ?? 5 },
      usualWeekday: await this.usualWeekday(tx, storeId, s),
    };
  }

  /** The weekday most orders to this supplier were placed on lately, from two orders up. */
  private async usualWeekday(tx: Tx, storeId: string, s: Supplier): Promise<number | null> {
    const { timezone } = await tx.organization.findUniqueOrThrow({
      where: { id: storeId },
      select: { timezone: true },
    });
    const today = localDate(timezone);
    const where = {
      createdAt: { gte: zonedToUtc(addDays(today, -USUAL_LOOKBACK_DAYS), '00:00', timezone) },
      status: { not: 'cancelled' as const },
    };
    const rows =
      s.kind === 'manual'
        ? await tx.customSupplierOrder.findMany({
            where: { ...where, organizationId: storeId, supplierId: s.id },
            select: { createdAt: true },
          })
        : await tx.order.findMany({
            where: { ...where, organizationId: s.id, contractorOrgId: storeId },
            select: { createdAt: true },
          });
    const counts = new Array<number>(7).fill(0);
    for (const o of rows) counts[weekdayOfDate(localDate(timezone, o.createdAt))]!++;
    const most = Math.max(...counts);
    return most >= 2 ? counts.indexOf(most) : null;
  }
}

const kept = (r: SupplierReminder) => ({
  time: r.time,
  order: { on: r.orderOn, weekdays: r.orderWeekdays },
  pay: { on: r.payOn, day: r.payDay },
  taxInvoice: { on: r.taxOn, day: r.taxDay },
});

/** The first day of the month after, and of the one before, a date. */
function nextMonth(date: string): string {
  return `${addDays(`${date.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;
}
function previousMonth(date: string): string {
  return `${addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7)}-01`;
}
