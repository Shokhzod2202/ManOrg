import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate, localTime, weekdayIn } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type PaymentRequestSetting } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
/** Deliveries whose value counts (F-001 rule 1), as in FinanceService. */
const VALUED = ['completed', 'confirmed', 'change_requested'] as const;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export type ReminderMode = 'off' | 'weekly' | 'days_after';

export interface RequestRule {
  afterDelivery: boolean;
  reminder: ReminderMode;
  /** 0 = Sunday; used by weekly. */
  weekday: number;
  /** HH:MM in the distributor's time zone. */
  time: string;
  /** Used by days_after. */
  days: number;
}

export interface SaveInput extends RequestRule {
  contractorId: string | null;
  version: number;
  custom: boolean;
}

/** No row yet: nothing is asked, as before this feature. */
const OFF: RequestRule = {
  afterDelivery: false,
  reminder: 'off',
  weekday: 1,
  time: '10:00',
  days: 7,
};

const ruleOf = (r: PaymentRequestSetting): RequestRule => ({
  afterDelivery: r.afterDelivery,
  reminder: r.reminder as ReminderMode,
  weekday: r.reminderWeekday,
  time: r.reminderTime,
  days: r.reminderDays,
});

/**
 * Decided 2026-12-10 (owner): a distributor asks its stores for payment without chasing them by
 * hand. After a delivery is confirmed the store's admins get the amount and what is due in total;
 * on a schedule (every week on a day, or N days after an unpaid delivery) they get a reminder.
 * The distributor sets a default and may override it per store. Due is delivered value minus
 * approved and waiting payments, so a store that already paid is never asked again. One reminder
 * per store per day at most, scheduled or by hand. Bakeries are unchanged.
 */
@Injectable()
export class PaymentRequestsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  get(user: AuthUser, org: OrgContext) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), (tx) => this.present(tx, org.organizationId));
  }

  save(user: AuthUser, org: OrgContext, input: SaveInput) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const sellerId = org.organizationId;
      if (input.contractorId) await this.link(tx, sellerId, input.contractorId);
      const before = await tx.paymentRequestSetting.findFirst({
        where: { organizationId: sellerId, contractorOrgId: input.contractorId },
      });
      if ((before?.version ?? 0) !== input.version) throw Errors.versionConflict();
      const data = {
        custom: input.contractorId ? input.custom : true,
        afterDelivery: input.afterDelivery,
        reminder: input.reminder,
        reminderWeekday: input.weekday,
        reminderTime: input.time,
        reminderDays: input.days,
        updatedById: user.userId,
      };
      if (before) {
        const r = await tx.paymentRequestSetting.updateMany({
          where: { id: before.id, version: input.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (r.count !== 1) throw Errors.versionConflict();
      } else {
        await tx.paymentRequestSetting.create({
          data: { ...data, organizationId: sellerId, contractorOrgId: input.contractorId },
        });
      }
      await this.audit.record(tx, {
        organizationId: sellerId,
        actor: actorFor(user),
        action: 'payment_requests.settings',
        entity: 'payment_request_setting',
        entityId: input.contractorId ?? sellerId,
        before: before ? { custom: before.custom, ...ruleOf(before) } : null,
        after: { custom: data.custom, ...this.pick(input) },
      });
      return this.present(tx, sellerId);
    });
  }

  /** A reminder now, by hand; at most one a day per store, shared with the schedule. */
  remindNow(user: AuthUser, org: OrgContext, contractorId: string) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const sellerId = org.organizationId;
      await this.link(tx, sellerId, contractorId);
      const due = await this.due(tx, sellerId, contractorId);
      if (due <= 0) return { sent: false, reason: 'nothing_due' as const, due };
      const today = await this.today(tx, sellerId);
      if (!(await this.claim(tx, sellerId, contractorId, today)))
        return { sent: false, reason: 'already_today' as const, due };
      await this.tell(tx, sellerId, contractorId, 'payment.reminder', {
        due,
        by: 'hand',
      });
      await this.audit.record(tx, {
        organizationId: sellerId,
        actor: actorFor(user),
        action: 'payment_requests.remind',
        entity: 'contractor_link',
        entityId: contractorId,
        before: null,
        after: { due, on: today },
      });
      return { sent: true, reason: null, due };
    });
  }

  /**
   * Called inside the delivery transaction once a delivery is confirmed (by the store, or at once
   * when the store does not approve deliveries). The transaction is in the seller's organization.
   */
  async afterDelivery(tx: Tx, deliveryId: string): Promise<void> {
    const d = await tx.delivery.findUnique({
      where: { id: deliveryId },
      select: {
        organizationId: true,
        contractorOrgId: true,
        deliveryDate: true,
        totalValue: true,
        bakery: { select: { type: true } },
      },
    });
    if (!d || d.bakery.type !== 'distributor' || !d.totalValue) return;
    const rule = await this.ruleFor(tx, d.organizationId, d.contractorOrgId);
    if (!rule.afterDelivery) return;
    const due = await this.due(tx, d.organizationId, d.contractorOrgId);
    if (due <= 0) return;
    await this.tell(
      tx,
      d.organizationId,
      d.contractorOrgId,
      'payment.requested',
      { deliveryId, deliveryDate: iso(d.deliveryDate), amount: d.totalValue, due },
      `payment.requested:${deliveryId}`,
    );
  }

  /** The reminder job (every 5 minutes): each store once on its day, after its time. */
  async runDue(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: 'distributor' },
        select: { id: true, timezone: true },
      }),
    );
    let sent = 0;
    for (const o of orgs) {
      const tz = o.timezone ?? 'Asia/Seoul';
      const today = localDate(tz, now);
      const time = localTime(tz, now);
      const weekday = weekdayIn(tz, now);
      sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const rows = await tx.paymentRequestSetting.findMany({ where: { organizationId: o.id } });
        if (!rows.some((r) => r.reminder !== 'off')) return 0;
        const links = await tx.contractorLink.findMany({
          where: { organizationId: o.id, status: 'approved' },
          select: { contractorOrgId: true, paymentRemindedOn: true },
        });
        let n = 0;
        for (const l of links) {
          if (l.paymentRemindedOn && iso(l.paymentRemindedOn) === today) continue;
          const rule = this.pickRule(rows, l.contractorOrgId);
          if (rule.reminder === 'off' || time < rule.time) continue;
          if (rule.reminder === 'weekly' && rule.weekday !== weekday) continue;
          let dated: string | null = null;
          if (rule.reminder === 'days_after') {
            dated = addDays(today, -rule.days);
            if (!(await this.unpaidOn(tx, o.id, l.contractorOrgId, dated))) continue;
          }
          const due = await this.due(tx, o.id, l.contractorOrgId);
          if (due <= 0) continue;
          if (!(await this.claim(tx, o.id, l.contractorOrgId, today))) continue;
          await this.tell(tx, o.id, l.contractorOrgId, 'payment.reminder', {
            due,
            by: rule.reminder,
            ...(dated ? { deliveryDate: dated } : {}),
          });
          n++;
        }
        return n;
      });
    }
    return sent;
  }

  // ------------------------------------------------------------------ helpers

  private async present(tx: Tx, sellerId: string) {
    const [rows, links] = await Promise.all([
      tx.paymentRequestSetting.findMany({ where: { organizationId: sellerId } }),
      tx.contractorLink.findMany({
        where: { organizationId: sellerId, status: 'approved' },
        select: { contractor: { select: { id: true, name: true } }, paymentRemindedOn: true },
      }),
    ]);
    const def = rows.find((r) => r.contractorOrgId === null);
    const defaultRule = def ? ruleOf(def) : OFF;
    const stores = [];
    for (const l of links.sort((a, b) => a.contractor.name.localeCompare(b.contractor.name))) {
      const row = rows.find((r) => r.contractorOrgId === l.contractor.id);
      const custom = row?.custom ?? false;
      stores.push({
        contractor: l.contractor,
        custom,
        version: row?.version ?? 0,
        rule: custom && row ? ruleOf(row) : defaultRule,
        due: await this.due(tx, sellerId, l.contractor.id),
        remindedOn: l.paymentRemindedOn ? iso(l.paymentRemindedOn) : null,
      });
    }
    return { default: { version: def?.version ?? 0, rule: defaultRule }, stores };
  }

  private pick(r: RequestRule): RequestRule {
    return {
      afterDelivery: r.afterDelivery,
      reminder: r.reminder,
      weekday: r.weekday,
      time: r.time,
      days: r.days,
    };
  }

  private pickRule(rows: PaymentRequestSetting[], contractorId: string): RequestRule {
    const own = rows.find((r) => r.contractorOrgId === contractorId && r.custom);
    const def = rows.find((r) => r.contractorOrgId === null);
    return own ? ruleOf(own) : def ? ruleOf(def) : OFF;
  }

  private async ruleFor(tx: Tx, sellerId: string, contractorId: string) {
    const rows = await tx.paymentRequestSetting.findMany({
      where: {
        organizationId: sellerId,
        OR: [{ contractorOrgId: null }, { contractorOrgId: contractorId }],
      },
    });
    return this.pickRule(rows, contractorId);
  }

  /** What the store still has to pay: delivered value minus approved and waiting payments. */
  private async due(tx: Tx, sellerId: string, contractorId: string): Promise<number> {
    const base = { organizationId: sellerId, contractorOrgId: contractorId };
    const [delivered, approved, pending] = await Promise.all([
      tx.delivery.aggregate({
        where: { ...base, status: { in: [...VALUED] } },
        _sum: { totalValue: true },
      }),
      tx.payment.aggregate({
        where: { ...base, status: 'approved' },
        _sum: { approvedAmount: true },
      }),
      tx.payment.aggregate({
        where: { ...base, status: 'pending' },
        _sum: { submittedAmount: true },
      }),
    ]);
    return (
      (delivered._sum.totalValue ?? 0) -
      (approved._sum.approvedAmount ?? 0) -
      (pending._sum.submittedAmount ?? 0)
    );
  }

  /** A delivery on that day still not fully covered by approved payments. */
  private async unpaidOn(tx: Tx, sellerId: string, contractorId: string, date: string) {
    const ds = await tx.delivery.findMany({
      where: {
        organizationId: sellerId,
        contractorOrgId: contractorId,
        deliveryDate: day(date),
        status: { in: [...VALUED] },
      },
      select: { id: true, totalValue: true },
    });
    for (const d of ds) {
      const paid = await tx.paymentAllocation.aggregate({
        where: { deliveryId: d.id, payment: { status: 'approved' } },
        _sum: { amount: true },
      });
      if ((d.totalValue ?? 0) > (paid._sum.amount ?? 0)) return true;
    }
    return false;
  }

  /** Marks the store reminded today; false when it already was (two instances, or by hand). */
  private async claim(tx: Tx, sellerId: string, contractorId: string, today: string) {
    const r = await tx.contractorLink.updateMany({
      where: {
        organizationId: sellerId,
        contractorOrgId: contractorId,
        status: 'approved',
        OR: [{ paymentRemindedOn: null }, { paymentRemindedOn: { not: day(today) } }],
      },
      data: { paymentRemindedOn: day(today) },
    });
    return r.count > 0;
  }

  /** Kept with the seller; the store's admins get it under the store's notification rules. */
  private async tell(
    tx: Tx,
    sellerId: string,
    contractorId: string,
    type: 'payment.requested' | 'payment.reminder',
    payload: Record<string, string | number>,
    dedupeKey?: string,
  ) {
    const seller = await tx.organization.findUnique({
      where: { id: sellerId },
      select: { name: true },
    });
    await switchOrganization(tx, contractorId);
    const admins = await tx.membership.findMany({
      where: { organizationId: contractorId, status: 'active', role: 'admin' },
      select: { userId: true },
    });
    await switchOrganization(tx, sellerId);
    await this.notifications.notify(tx, {
      organizationId: sellerId,
      userIds: admins.map((a) => a.userId),
      type,
      payload: { ...payload, sellerId, sellerName: seller?.name ?? '' },
      audienceOrgId: contractorId,
      ...(dedupeKey ? { dedupeKey } : {}),
    });
  }

  private async link(tx: Tx, sellerId: string, contractorId: string) {
    const l = await tx.contractorLink.findFirst({
      where: { organizationId: sellerId, contractorOrgId: contractorId, status: 'approved' },
      select: { id: true },
    });
    if (!l) throw Errors.notFound('Store');
  }

  private async today(tx: Tx, sellerId: string) {
    const o = await tx.organization.findUnique({
      where: { id: sellerId },
      select: { timezone: true },
    });
    return localDate(o?.timezone ?? 'Asia/Seoul');
  }

  private assertDistributor(org: OrgContext) {
    if (org.organizationType !== 'distributor') throw Errors.forbidden();
  }
}
