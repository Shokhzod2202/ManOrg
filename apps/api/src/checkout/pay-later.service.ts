import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate, localTime } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { markPaid, notifyClient, receiptNo, releaseHold, settingsFor } from './core';
import { PAY_LATER_TZ } from './pay-later';
import { type SettlePayLaterInput } from './pay-later.schemas';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
/** A reminder goes out in the morning, never at night. */
const REMIND_FROM = '10:00';
const REMIND_UNTIL = '20:00';
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Decided 2026-12-30: purchases clients took to pay later. The store sees who owes what and by when,
 * and settles one by hand when the money came another way (cash) or the items came back. A transfer
 * the client sends goes through To check like any other.
 */
@Injectable()
export class PayLaterService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Everyone who still owes, the earliest day first. */
  list(user: AuthUser, org: OrgContext, now = new Date()) {
    return this.run(user, org, async (tx) => {
      const settings = await settingsFor(tx, org.organizationId);
      const rows = await tx.clientPurchase.findMany({
        where: {
          organizationId: org.organizationId,
          status: 'pending_payment',
          payLaterAt: { not: null },
        },
        orderBy: [{ payBy: 'asc' }, { payLaterAt: 'asc' }],
        include: {
          lines: { orderBy: { createdAt: 'asc' }, select: { name: true, quantity: true } },
        },
      });
      const people = await tx.user.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
        select: { id: true, name: true },
      });
      const today = localDate(PAY_LATER_TZ, now);
      const items = rows.map((p) => {
        const payBy = iso(p.payBy);
        return {
          id: p.id,
          receiptNo: receiptNo(p.id),
          client: { userId: p.userId, name: people.find((x) => x.id === p.userId)?.name ?? '' },
          amount: p.transferAmount,
          total: p.total,
          takenAt: p.payLaterAt,
          payBy,
          overdue: payBy !== null && payBy < today,
          /** The client says the transfer is sent: it waits in To check. */
          sentAt: p.sentAt,
          lines: p.lines,
        };
      });
      return {
        on: settings.payLaterEnabled,
        max: settings.payLaterMax,
        days: settings.payLaterDays,
        owed: items.reduce((n, x) => n + x.amount, 0),
        overdue: items.filter((x) => x.overdue).length,
        items,
      };
    });
  }

  /** The money came another way, or the items came back. Audited; the client is told. */
  settle(user: AuthUser, org: OrgContext, id: string, input: SettlePayLaterInput) {
    return this.run(user, org, async (tx) => {
      const p = await tx.clientPurchase.findFirst({
        where: { id, organizationId: org.organizationId, payLaterAt: { not: null } },
      });
      if (!p) throw Errors.notFound('Purchase');
      if (p.status !== 'pending_payment') {
        throw Errors.conflict('ALREADY_DECIDED', 'This purchase was decided.');
      }
      if (p.sentAt) {
        throw Errors.conflict('IN_TO_CHECK', 'The client sent a transfer. Decide it in To check.');
      }
      if (input.result === 'paid') {
        await markPaid(tx, p, user.userId, { reviewedById: user.userId });
      } else {
        const now = new Date();
        const done = await tx.clientPurchase.updateMany({
          where: { id, status: 'pending_payment', sentAt: null },
          data: {
            status: 'cancelled',
            cancelledAt: now,
            reviewedById: user.userId,
            reviewedAt: now,
            rejectReason: input.note,
            version: { increment: 1 },
          },
        });
        if (done.count !== 1) {
          throw Errors.conflict('ALREADY_DECIDED', 'This purchase was decided.');
        }
        await releaseHold(tx, p, user.userId);
      }
      await notifyClient(tx, org.organizationId, p.userId, 'client.pay_later_settled', {
        purchaseId: id,
        amount: p.transferAmount,
        paid: input.result === 'paid',
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: `client_purchase.pay_later_${input.result}`,
        entity: 'client_purchase',
        entityId: id,
        before: { status: 'pending_payment', payBy: iso(p.payBy) },
        after: {
          status: input.result === 'paid' ? 'paid' : 'cancelled',
          amount: p.transferAmount,
          note: input.note ?? null,
        },
      });
      return { id, status: input.result === 'paid' ? 'paid' : 'cancelled' };
    });
  }

  /** One friendly reminder on the last day, in the daytime. Never a second one by itself. */
  async runDue(now = new Date()): Promise<number> {
    const time = localTime(PAY_LATER_TZ, now);
    if (time < REMIND_FROM || time >= REMIND_UNTIL) return 0;
    const today = new Date(`${localDate(PAY_LATER_TZ, now)}T00:00:00Z`);
    const stores = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: 'contractor' },
        select: { id: true, name: true },
      }),
    );
    let sent = 0;
    for (const store of stores) {
      sent += await this.db.run({ organizationId: store.id, userId: SYSTEM_USER }, async (tx) => {
        const due = await tx.clientPurchase.findMany({
          where: {
            organizationId: store.id,
            status: 'pending_payment',
            payLaterAt: { not: null },
            payLaterRemindedAt: null,
            sentAt: null,
            payBy: today,
          },
          select: { id: true, userId: true, transferAmount: true },
        });
        for (const p of due) {
          await tx.clientPurchase.update({
            where: { id: p.id },
            data: { payLaterRemindedAt: now },
          });
          await notifyClient(tx, store.id, p.userId, 'client.pay_later_due', {
            purchaseId: p.id,
            amount: p.transferAmount,
            store: store.name,
          });
        }
        return due.length;
      });
    }
    return sent;
  }

  private run<T>(user: AuthUser, org: OrgContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Handheld checkout is for stores.');
    }
    return this.db.run(dbContext(user, org), fn);
  }
}
