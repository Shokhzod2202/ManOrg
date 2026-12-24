import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { StorageService } from '../storage/storage.service';
import { type CouponGlanceInput, type CouponOrdersQuery } from './coupon-orders.schemas';
import { receiptNo } from './core';

const TZ = 'Asia/Seoul';
const startOf = (day: string) => zonedToUtc(day, '00:00', TZ);
const LIMIT = 500;

/** Statuses that gave the client coupon money. */
const GIVEN = ['approved'];

/**
 * The first and the day after the last day of a period, in Seoul. A week starts on Monday.
 * Decided 2026-12-24 (owner plan): coupon history by day, week or month.
 */
export function periodRange(period: 'day' | 'week' | 'month', day: string) {
  if (period === 'day') return { from: day, to: addDays(day, 1) };
  if (period === 'week') {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    const from = addDays(day, -((weekday + 6) % 7));
    return { from, to: addDays(from, 7) };
  }
  const from = `${day.slice(0, 8)}01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: next.toISOString().slice(0, 10) };
}

/** Which list an order belongs to: still to pay, to glance at, on hold, done or rejected. */
export function couponState(o: {
  status: string;
  sentAt: Date | null;
  autoApproved: boolean;
  transferCheckedAt: Date | null;
  heldAt: Date | null;
}): 'waiting' | 'to_glance' | 'on_hold' | 'approved' | 'rejected' | 'cancelled' {
  if (o.status === 'pending_payment') return o.sentAt ? 'waiting' : 'cancelled';
  if (o.status === 'rejected') return 'rejected';
  if (o.status === 'cancelled') return 'cancelled';
  if (o.autoApproved && !o.transferCheckedAt) return o.heldAt ? 'on_hold' : 'to_glance';
  return 'approved';
}

/**
 * Decided 2026-12-24 (owner): coupon purchases apart from purchase transfers. A list with a
 * day, week or month history, and the coupons a bank SMS approved on their own, which wait until
 * an admin taps "Looks right" or "Something's wrong".
 */
@Injectable()
export class CouponOrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  list(user: AuthUser, org: OrgContext, q: CouponOrdersQuery) {
    const day = q.day ?? localDate(TZ, new Date());
    const range = periodRange(q.period, day);
    const sentAt = { gte: startOf(range.from), lt: startOf(range.to) };
    const orgId = org.organizationId;
    // Open lists (to glance at, on hold, waiting) are shown whatever the period, so nothing is
    // missed; the history filters (all, approved, rejected) follow the period.
    const where =
      q.filter === 'to_glance'
        ? { status: 'approved', autoApproved: true, transferCheckedAt: null, heldAt: null }
        : q.filter === 'on_hold'
          ? {
              status: 'approved',
              autoApproved: true,
              transferCheckedAt: null,
              heldAt: { not: null },
            }
          : q.filter === 'waiting'
            ? { status: 'pending_payment', sentAt: { not: null } }
            : q.filter === 'approved'
              ? { status: { in: GIVEN }, sentAt }
              : q.filter === 'rejected'
                ? { status: 'rejected', sentAt }
                : { sentAt };
    return this.run(user, org, async (tx) => {
      const rows = await tx.couponOrder.findMany({
        where: { organizationId: orgId, ...where },
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        take: LIMIT,
      });
      const inPeriod = await tx.couponOrder.findMany({
        where: { organizationId: orgId, sentAt },
        select: { status: true, price: true, value: true },
      });
      const given = inPeriod.filter((o) => GIVEN.includes(o.status));
      const openToGlance = await tx.couponOrder.count({
        where: {
          organizationId: orgId,
          status: 'approved',
          autoApproved: true,
          transferCheckedAt: null,
          heldAt: null,
        },
      });
      const openOnHold = await tx.couponOrder.count({
        where: {
          organizationId: orgId,
          status: 'approved',
          autoApproved: true,
          transferCheckedAt: null,
          heldAt: { not: null },
        },
      });
      const openWaiting = await tx.couponOrder.count({
        where: { organizationId: orgId, status: 'pending_payment', sentAt: { not: null } },
      });
      const spent = await tx.couponLedger.aggregate({
        where: { organizationId: orgId, kind: 'spend', createdAt: sentAt },
        _sum: { amount: true },
      });
      const balance = await tx.couponLedger.aggregate({
        where: { organizationId: orgId },
        _sum: { amount: true },
      });
      const people = [...new Set(rows.flatMap((r) => [r.userId, r.reviewedById, r.heldBy]))];
      const names = await this.names(
        tx,
        people.filter((x): x is string => !!x),
      );
      const sms = await tx.bankSmsMessage.findMany({
        where: { organizationId: orgId, couponOrderId: { in: rows.map((r) => r.id) } },
        orderBy: { createdAt: 'desc' },
        select: {
          couponOrderId: true,
          amount: true,
          depositor: true,
          createdAt: true,
          matchKind: true,
          matchScore: true,
          linkedBy: true,
        },
      });
      const items = [];
      for (const o of rows) {
        const m = sms.find((x) => x.couponOrderId === o.id);
        items.push({
          id: o.id,
          receiptNo: receiptNo(o.id),
          client: { userId: o.userId, name: names.get(o.userId) ?? '' },
          price: o.price,
          value: o.value,
          status: o.status,
          state: couponState(o),
          sentAt: o.sentAt,
          senderName: o.senderName,
          reviewedAt: o.reviewedAt,
          reviewedBy: o.reviewedById ? (names.get(o.reviewedById) ?? null) : null,
          rejectReason: o.rejectReason,
          autoApproved: o.autoApproved,
          glancedAt: o.autoApproved ? o.transferCheckedAt : null,
          held: o.heldAt
            ? {
                at: o.heldAt,
                by: o.heldBy ? (names.get(o.heldBy) ?? null) : null,
                note: o.heldNote ?? '',
              }
            : null,
          amountDiffers: o.smsAmountDiffers,
          sms: m
            ? {
                amount: m.amount,
                depositor: m.depositor,
                receivedAt: m.createdAt,
                matchKind: m.linkedBy ? 'by_hand' : m.matchKind,
                matchScore: m.matchScore,
              }
            : null,
          proof: o.proofKey
            ? {
                url: await this.storage.signedUrl(o.proofKey),
                type: o.proofType ?? 'image/jpeg',
              }
            : null,
        });
      }
      return {
        period: q.period,
        day,
        from: range.from,
        to: addDays(range.to, -1),
        filter: q.filter,
        items,
        summary: {
          bought: given.length,
          received: given.reduce((n, o) => n + o.price, 0),
          valueGiven: given.reduce((n, o) => n + o.value, 0),
          used: -(spent._sum.amount ?? 0),
          unused: balance._sum.amount ?? 0,
          rejected: inPeriod.filter((o) => o.status === 'rejected').length,
        },
        open: { toGlance: openToGlance, onHold: openOnHold, waiting: openWaiting },
      };
    });
  }

  /**
   * "Looks right" ends the glance (and a hold); "Something's wrong" puts the coupon on hold with
   * a note. Neither changes coupon money: a wrong one is fixed with a coupon adjustment.
   */
  glance(user: AuthUser, org: OrgContext, id: string, input: CouponGlanceInput) {
    return this.run(user, org, async (tx) => {
      const o = await tx.couponOrder.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!o) throw Errors.notFound('Coupon order');
      if (o.status !== 'approved' || !o.autoApproved || o.transferCheckedAt) {
        throw Errors.conflict('NOT_TO_GLANCE', 'This coupon has nothing to glance at.');
      }
      const now = new Date();
      const looksRight = input.result === 'looks_right';
      if (!looksRight && o.heldAt) {
        throw Errors.conflict('ALREADY_HELD', 'This coupon is already on hold.');
      }
      const done = await tx.couponOrder.updateMany({
        where: { id, version: o.version, transferCheckedAt: null },
        data: looksRight
          ? {
              transferCheckedAt: now,
              transferCheckedBy: user.userId,
              version: { increment: 1 },
            }
          : {
              heldAt: now,
              heldBy: user.userId,
              heldNote: input.note ?? '',
              version: { increment: 1 },
            },
      });
      if (done.count !== 1) {
        throw Errors.conflict('STALE', 'Someone else just changed this coupon. Reload.');
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: looksRight ? 'coupon_order.glance_ok' : 'coupon_order.hold',
        entity: 'coupon_order',
        entityId: id,
        before: {
          transferCheckedAt: null,
          heldAt: o.heldAt,
          heldNote: o.heldNote,
        },
        after: looksRight
          ? { transferCheckedAt: now, heldAt: o.heldAt, note: input.note ?? null }
          : { heldAt: now, heldNote: input.note ?? '' },
      });
      const row = await tx.couponOrder.findUniqueOrThrow({ where: { id } });
      return {
        order: {
          id: row.id,
          state: couponState(row),
          glancedAt: row.transferCheckedAt,
          held: row.heldAt ? { at: row.heldAt, note: row.heldNote ?? '' } : null,
        },
      };
    });
  }

  private run<T>(user: AuthUser, org: OrgContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Handheld checkout is for stores.');
    }
    return this.db.run(dbContext(user, org), fn);
  }

  private async names(tx: Tx, ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const rows = await tx.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }
}
