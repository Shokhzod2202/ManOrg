import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { actorFor, AuditService } from '../audit/audit.service';
import { verifyPassword } from '../auth/password';
import { balanceAt, DELETED_PHONE, pointsAt } from '../checkout/core';
import { Errors } from '../common/errors';
import { type AuthUser } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';

export const deleteAccountSchema = z.strictObject({
  /** Required when the account has a password. */
  password: z.string().min(1).max(200).optional(),
  /** Confirms that the coupon money and points left at the stores are given up. */
  giveUpBalance: z.boolean().default(false),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

/** What a store or a bakery sees in place of the name once the account is gone. */
export const DELETED_NAME = 'Deleted account';

export interface DeletionCheck {
  hasPassword: boolean;
  /** Organizations this person is the only owner of: hand them over or delete them first. */
  ownedAlone: { id: string; name: string }[];
  /** Organizations this person leaves when the account is deleted. */
  leaving: { id: string; name: string }[];
  /** HayPay money left at each store, given up with the account. */
  balances: { storeId: string; storeName: string; coupons: number; points: number }[];
  /** HayPay payments, coupon orders and refunds that are not finished yet. */
  unfinished: number;
}

/**
 * Decided 2026-12-29 (owner, native apps plan): a person deletes their own account, which both app
 * stores require. What identifies the person is erased at once and every session ends. Payment,
 * purchase, order and shift records stay with the organization they belong to.
 */
@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  check(user: AuthUser): Promise<DeletionCheck> {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const me = await this.account(tx, user.userId);
      return this.read(tx, user.userId, me.passwordHash !== null);
    });
  }

  delete(user: AuthUser, input: DeleteAccountInput): Promise<{ deleted: true }> {
    if (user.viaBot) throw Errors.forbidden('Only the person can delete their own account.');
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const userId = user.userId;
      const me = await this.account(tx, userId);
      if (me.passwordHash) {
        if (!input.password) throw Errors.validation({ password: ['Enter your password.'] });
        if (!(await verifyPassword(me.passwordHash, input.password)))
          throw Errors.validation({ password: ['Your password is incorrect.'] });
      }
      const check = await this.read(tx, userId, me.passwordHash !== null);
      if (check.ownedAlone.length)
        throw Errors.conflict(
          'LAST_OWNER',
          'You are the only owner of an organization. Hand ownership to someone first, or delete the organization.',
        );
      if (check.unfinished)
        throw Errors.conflict(
          'UNFINISHED_PAYMENTS',
          'A payment, coupon order or refund is not finished yet. Cancel it or wait for the store, then try again.',
        );
      if (check.balances.length && !input.giveUpBalance)
        throw Errors.conflict(
          'BALANCE_LEFT',
          'You still have coupons or points. Spend them first, or confirm that you give them up.',
        );

      const now = new Date();
      await this.leaveEverything(tx, user, me.name, now);
      await switchOrganization(tx, '');
      // The phone number is freed, so the person can sign up again. The row itself stays: a
      // client's purchases belong to the store's records.
      await tx.clientProfile.updateMany({
        where: { userId },
        data: { phone: `${DELETED_PHONE}${userId}`, phoneVerifiedAt: null, bankHolderName: '' },
      });
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.agentConnection.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, refreshHash: null, version: { increment: 1 } },
      });
      await tx.deviceToken.deleteMany({ where: { userId } });
      await tx.telegramLinkCode.deleteMany({ where: { userId } });
      await tx.telegramLink.deleteMany({ where: { userId } });
      await tx.telegramStoreLink.deleteMany({ where: { userId } });
      await tx.telegramStoreChatLink.deleteMany({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: {
          name: DELETED_NAME,
          email: null,
          passwordHash: null,
          avatarKey: null,
          preferences: {},
          deletedAt: now,
        },
      });
      await this.audit.record(tx, {
        organizationId: null,
        actor: actorFor(user),
        action: 'user.delete',
        entity: 'user',
        entityId: userId,
        before: { deletedAt: null },
        after: {
          deletedAt: now,
          organizationsLeft: check.leaving.map((o) => o.id),
          balancesGivenUp: check.balances.map(({ storeId, coupons, points }) => ({
            storeId,
            coupons,
            points,
          })),
        },
      });
      return { deleted: true as const };
    });
  }

  private async account(tx: Tx, userId: string) {
    const me = await tx.user.findUnique({
      where: { id: userId },
      select: { name: true, passwordHash: true, deletedAt: true },
    });
    if (!me || me.deletedAt) throw Errors.unauthenticated();
    return me;
  }

  private async read(tx: Tx, userId: string, hasPassword: boolean): Promise<DeletionCheck> {
    const memberships = await tx.membership.findMany({
      where: { userId, status: { in: ['active', 'pending'] } },
      select: {
        status: true,
        owner: true,
        organizationId: true,
        organization: { select: { name: true, deletedAt: true } },
      },
    });
    const stores = await tx.storeClient.findMany({
      where: { userId },
      select: { organizationId: true, organization: { select: { name: true } } },
    });
    const ownedAlone: DeletionCheck['ownedAlone'] = [];
    for (const m of memberships) {
      if (m.status !== 'active' || !m.owner || m.organization.deletedAt) continue;
      await switchOrganization(tx, m.organizationId);
      const owners = await tx.membership.count({
        where: { organizationId: m.organizationId, status: 'active', owner: true },
      });
      if (owners <= 1) ownedAlone.push({ id: m.organizationId, name: m.organization.name });
    }
    const balances: DeletionCheck['balances'] = [];
    const groups = new Set<string>();
    let unfinished = 0;
    for (const s of stores) {
      const organizationId = s.organizationId;
      await switchOrganization(tx, organizationId);
      const { balance, groupId } = await balanceAt(tx, userId, organizationId);
      // A coupon group's balance works in all its stores; it is one amount, so it counts once.
      const coupons = groupId && groups.has(groupId) ? 0 : balance;
      if (groupId) groups.add(groupId);
      const points = await pointsAt(tx, userId, organizationId);
      if (coupons > 0 || points > 0)
        balances.push({
          storeId: organizationId,
          storeName: s.organization.name,
          coupons,
          points,
        });
      unfinished += await tx.clientPurchase.count({
        where: { organizationId, userId, status: 'pending_payment' },
      });
      unfinished += await tx.couponOrder.count({
        where: { organizationId, userId, status: 'pending_payment' },
      });
      unfinished += await tx.pickupOrder.count({
        where: { organizationId, userId, status: { in: ['placed', 'ready'] } },
      });
      unfinished += await tx.refundRequest.count({
        where: { organizationId, userId, status: 'pending' },
      });
    }
    await switchOrganization(tx, '');
    return {
      hasPassword,
      ownedAlone,
      leaving: memberships
        .filter((m) => !m.organization.deletedAt)
        .map((m) => ({ id: m.organizationId, name: m.organization.name })),
      balances,
      unfinished,
    };
  }

  /** Ends each membership and each store connection in that organization's own context. */
  private async leaveEverything(tx: Tx, user: AuthUser, name: string, now: Date): Promise<void> {
    const userId = user.userId;
    await switchOrganization(tx, '');
    const memberships = await tx.membership.findMany({
      where: { userId, status: { in: ['active', 'pending'] } },
      select: { id: true, organizationId: true, status: true, role: true, owner: true },
    });
    const everMember = await tx.membership.findMany({
      where: { userId, displayName: null, status: { in: ['active', 'removed'] } },
      select: { id: true, organizationId: true },
    });
    const stores = await tx.storeClient.findMany({
      where: { userId },
      select: { id: true, organizationId: true, leftAt: true },
    });
    for (const m of everMember) {
      // Shift, pay and order records must still say who did the work, so the organization keeps
      // the name it knew.
      await switchOrganization(tx, m.organizationId);
      await tx.membership.update({ where: { id: m.id }, data: { displayName: name } });
    }
    for (const m of memberships) {
      const organizationId = m.organizationId;
      await switchOrganization(tx, organizationId);
      const after = await tx.membership.update({
        where: { id: m.id },
        data:
          m.status === 'pending'
            ? { status: 'rejected', decidedAt: now, version: { increment: 1 } }
            : { status: 'removed', owner: false, removedAt: now, version: { increment: 1 } },
        select: { status: true, role: true, owner: true },
      });
      await tx.userHabit.deleteMany({ where: { organizationId, userId } });
      await this.audit.record(tx, {
        organizationId,
        actor: actorFor(user),
        action: 'membership.account_deleted',
        entity: 'membership',
        entityId: m.id,
        before: { status: m.status, role: m.role, owner: m.owner },
        after,
      });
    }
    for (const s of stores) {
      const organizationId = s.organizationId;
      await switchOrganization(tx, organizationId);
      await tx.clientBankName.updateMany({
        where: { organizationId, userId, forgottenAt: null },
        data: { forgottenAt: now, forgottenBy: userId },
      });
      if (s.leftAt) continue;
      await tx.storeClient.update({ where: { id: s.id }, data: { leftAt: now } });
      await this.audit.record(tx, {
        organizationId,
        actor: actorFor(user),
        action: 'store_client.account_deleted',
        entity: 'store_client',
        entityId: s.id,
        before: { leftAt: null },
        after: { left: true },
      });
    }
  }
}
