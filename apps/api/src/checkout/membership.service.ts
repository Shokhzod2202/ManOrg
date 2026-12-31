import { Injectable } from '@nestjs/common';
import { actorFor, AuditService, userActor } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate, localTime } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchUser, type Tx } from '../database/prisma-client';
import { balanceAt, lockClient, notifyClient, settingsFor, writeLedger } from './core';
import { DAY_MS, MEMBERSHIP_MAX_DAYS, openMemberships, unusedPart } from './membership';
import {
  type EndMembershipInput,
  type GiveMembershipInput,
  type JoinMembershipInput,
} from './membership.schemas';

const TZ = 'Asia/Seoul';
const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
/** Told this many days before the end, in the daytime. */
const REMIND_DAYS = 3;
const REMIND_FROM = '10:00';
const REMIND_UNTIL = '20:00';

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-membership.md): a client buys a store's membership
 * with their coupon balance and pays member prices until it ends. It never renews by itself. The
 * store can give one, or end one early; then the money for the unused days goes back.
 */
@Injectable()
export class MembershipService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Buys a membership inside the client's own transaction; the next one starts when this ends. */
  async join(tx: Tx, userId: string, storeId: string, seen: JoinMembershipInput) {
    const s = await settingsFor(tx, storeId);
    if (!s.membershipEnabled)
      throw Errors.conflict('MEMBERSHIP_OFF', 'This store has no membership now.');
    if (
      seen.price !== s.membershipPrice ||
      seen.days !== s.membershipDays ||
      Math.round(seen.discount * 100) !== s.membershipDiscountBp
    )
      throw Errors.conflict('MEMBERSHIP_CHANGED', 'The store changed its membership. Look again.');
    await lockClient(tx, userId);
    const now = new Date();
    const startsAt = await this.nextStart(tx, storeId, userId, now);
    const b = await balanceAt(tx, userId, storeId);
    if (b.balance < s.membershipPrice)
      throw Errors.unprocessable('COUPON_SHORT', 'Your coupon balance is not enough.');
    const row = await tx.clientMembership.create({
      data: {
        organizationId: storeId,
        userId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + s.membershipDays * DAY_MS),
        days: s.membershipDays,
        price: s.membershipPrice,
        discountBp: s.membershipDiscountBp,
      },
    });
    await writeLedger(tx, {
      organizationId: storeId,
      userId,
      couponGroupId: b.groupId,
      amount: -s.membershipPrice,
      kind: 'spend',
      actorId: userId,
      reason: 'Membership',
    });
    await this.audit.record(tx, {
      organizationId: storeId,
      actor: userActor(userId),
      action: 'membership.join',
      entity: 'client_membership',
      entityId: row.id,
      after: { price: row.price, days: row.days, discountBp: row.discountBp, endsAt: row.endsAt },
    });
  }

  give(user: AuthUser, org: OrgContext, clientId: string, input: GiveMembershipInput) {
    return this.run(user, org, async (tx) => {
      await this.client(tx, org.organizationId, clientId);
      const s = await settingsFor(tx, org.organizationId);
      if (!s.membershipEnabled)
        throw Errors.conflict('MEMBERSHIP_OFF', 'Turn membership on in Setup first.');
      await lockClient(tx, clientId);
      const now = new Date();
      const startsAt = await this.nextStart(tx, org.organizationId, clientId, now);
      const row = await tx.clientMembership.create({
        data: {
          organizationId: org.organizationId,
          userId: clientId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + input.days * DAY_MS),
          days: input.days,
          price: 0,
          discountBp: s.membershipDiscountBp,
          givenById: user.userId,
          reason: input.reason,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'membership.give',
        entity: 'client_membership',
        entityId: row.id,
        after: { clientId, days: input.days, endsAt: row.endsAt, reason: input.reason },
      });
      await notifyClient(tx, org.organizationId, clientId, 'client.membership_given', {
        storeId: org.organizationId,
        store: await this.storeName(tx, org.organizationId),
        until: localDate(TZ, row.endsAt),
      });
      return { until: row.endsAt };
    });
  }

  /** Ends every open membership of this client here; the unused part of the money goes back. */
  end(user: AuthUser, org: OrgContext, clientId: string, input: EndMembershipInput) {
    return this.run(user, org, async (tx) => {
      const organizationId = org.organizationId;
      await this.client(tx, organizationId, clientId);
      await lockClient(tx, clientId);
      const now = new Date();
      const open = await openMemberships(tx, organizationId, clientId, now);
      if (!open.length) throw Errors.conflict('NOT_A_MEMBER', 'This client is not a member now.');
      let refunded = 0;
      for (const m of open) {
        const back = unusedPart(m, now);
        refunded += back;
        await tx.clientMembership.update({
          where: { id: m.id },
          data: {
            endedAt: now,
            endedById: user.userId,
            endReason: input.reason,
            refunded: back,
          },
        });
        await this.audit.record(tx, {
          organizationId,
          actor: actorFor(user),
          action: 'membership.end',
          entity: 'client_membership',
          entityId: m.id,
          before: { endsAt: m.endsAt },
          after: { endedAt: now, refunded: back, reason: input.reason },
        });
      }
      await switchUser(tx, clientId);
      const { groupId } = await balanceAt(tx, clientId, organizationId);
      await switchUser(tx, user.userId);
      await writeLedger(tx, {
        organizationId,
        userId: clientId,
        couponGroupId: groupId,
        amount: refunded,
        kind: 'refund',
        actorId: user.userId,
        reason: 'Membership',
      });
      await notifyClient(tx, organizationId, clientId, 'client.membership_ended', {
        storeId: organizationId,
        store: await this.storeName(tx, organizationId),
        reason: input.reason,
        amount: refunded,
      });
      return { refunded };
    });
  }

  /** One notice before the end, so nobody is surprised by the shelf price; never a renewal. */
  async runDue(now = new Date()): Promise<number> {
    const time = localTime(TZ, now);
    if (time < REMIND_FROM || time >= REMIND_UNTIL) return 0;
    const stores = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: 'contractor' },
        select: { id: true, name: true },
      }),
    );
    let sent = 0;
    for (const store of stores) {
      sent += await this.db.run({ organizationId: store.id, userId: SYSTEM_USER }, async (tx) => {
        const open = await tx.clientMembership.findMany({
          where: { organizationId: store.id, endedAt: null, endsAt: { gt: now } },
          orderBy: { endsAt: 'asc' },
        });
        let n = 0;
        for (const m of open) {
          if (m.remindedAt || m.endsAt.getTime() - now.getTime() > REMIND_DAYS * DAY_MS) continue;
          // A few days given are over soon by nature, and a next one means nothing ends.
          if (m.days <= REMIND_DAYS) continue;
          if (open.some((x) => x.userId === m.userId && x.endsAt > m.endsAt)) continue;
          await tx.clientMembership.update({ where: { id: m.id }, data: { remindedAt: now } });
          await notifyClient(tx, store.id, m.userId, 'client.membership_ending', {
            storeId: store.id,
            store: store.name,
            until: localDate(TZ, m.endsAt),
          });
          n++;
        }
        return n;
      });
    }
    return sent;
  }

  /** After the last one there is; no more than a year ahead. */
  private async nextStart(tx: Tx, storeId: string, userId: string, now: Date): Promise<Date> {
    const open = await openMemberships(tx, storeId, userId, now);
    const last = Math.max(now.getTime(), ...open.map((m) => m.endsAt.getTime()));
    if (last - now.getTime() >= MEMBERSHIP_MAX_DAYS * DAY_MS)
      throw Errors.conflict('MEMBERSHIP_LONG', 'This membership already runs for a year.');
    return new Date(last);
  }

  private async client(tx: Tx, storeId: string, userId: string) {
    const c = await tx.storeClient.findFirst({ where: { organizationId: storeId, userId } });
    if (!c) throw Errors.notFound('Client');
  }

  private async storeName(tx: Tx, id: string): Promise<string> {
    const o = await tx.organization.findUnique({ where: { id }, select: { name: true } });
    return o?.name ?? '';
  }

  private run<T>(user: AuthUser, org: OrgContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (org.organizationType !== 'contractor')
      throw Errors.forbidden('Handheld checkout is for stores.');
    return this.db.run(dbContext(user, org), fn);
  }
}
