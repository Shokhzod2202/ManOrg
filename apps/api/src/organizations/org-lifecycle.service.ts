import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { verifyPassword } from '../auth/password';
import { Errors } from '../common/errors';
import { TYPE_LABEL } from '../common/org-types';
import { type AuthUser } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';

/** Decided 2026-12-11 (owner): an owner restores a deleted organization within 30 days. */
export const RESTORE_DAYS = 30;
const DAY = 86_400_000;

const restorableUntil = (deletedAt: Date) => new Date(deletedAt.getTime() + RESTORE_DAYS * DAY);

/**
 * Decided 2026-12-11 (owner): a person's organizations in one list (Organization management):
 * joined, waiting for approval and deleted ones, each with what the person may do (leave, delete
 * as the owner, restore within 30 days). Deleting never removes data: the organization is marked,
 * hidden from search and closed to its members (OrgContextGuard) until it is restored.
 */
@Injectable()
export class OrgLifecycleService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  mine(user: AuthUser) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const rows = await tx.membership.findMany({
        where: { userId: user.userId, status: { in: ['active', 'pending'] } },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          role: true,
          status: true,
          owner: true,
          createdAt: true,
          organization: {
            select: { id: true, name: true, type: true, deletedAt: true, suspendedAt: true },
          },
        },
      });
      const now = Date.now();
      return {
        items: rows.map((m) => {
          const o = m.organization;
          const until = o.deletedAt ? restorableUntil(o.deletedAt) : null;
          return {
            membershipId: m.id,
            status: m.status,
            role: m.role,
            owner: m.owner,
            requestedAt: m.createdAt,
            organization: {
              id: o.id,
              name: o.name,
              type: o.type,
              typeLabel: TYPE_LABEL[o.type],
              suspended: o.suspendedAt !== null,
              deletedAt: o.deletedAt,
              restorableUntil: until,
            },
            canRestore: Boolean(until && m.owner && m.status === 'active' && until.getTime() > now),
          };
        }),
      };
    });
  }

  /**
   * Leaving ends the person's membership (or withdraws a request). The last owner cannot leave:
   * they hand ownership over first, or delete the organization.
   */
  leave(user: AuthUser, organizationId: string) {
    return this.db.run({ organizationId, userId: user.userId }, async (tx) => {
      const m = await this.myMembership(tx, user, organizationId, ['active', 'pending']);
      if (m.status === 'active' && m.owner) {
        const owners = await tx.membership.count({
          where: { organizationId, status: 'active', owner: true },
        });
        if (owners <= 1)
          throw Errors.conflict(
            'LAST_OWNER',
            'You are the only owner. Hand ownership to someone first, or delete the organization.',
          );
      }
      const after = await tx.membership.update({
        where: { id: m.id },
        data:
          m.status === 'pending'
            ? { status: 'rejected', decidedAt: new Date(), version: { increment: 1 } }
            : {
                status: 'removed',
                owner: false,
                removedAt: new Date(),
                version: { increment: 1 },
              },
        select: { id: true, status: true, role: true, owner: true },
      });
      await this.audit.record(tx, {
        organizationId,
        actor: actorFor(user),
        action: m.status === 'pending' ? 'membership.request_withdrawn' : 'membership.leave',
        entity: 'membership',
        entityId: m.id,
        before: { status: m.status, role: m.role, owner: m.owner },
        after,
      });
      return { left: true };
    });
  }

  /** The owner deletes the organization after typing their password. */
  delete(user: AuthUser, organizationId: string, password: string) {
    return this.db.run({ organizationId, userId: user.userId }, async (tx) => {
      const m = await this.myMembership(tx, user, organizationId, ['active']);
      if (!m.owner || user.viaBot) throw Errors.forbidden('Only an owner can delete it.');
      await confirmPassword(tx, user.userId, password);
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { id: true, name: true, deletedAt: true },
      });
      if (org.deletedAt) throw Errors.conflict('ALREADY_DELETED', 'It is already deleted.');
      const at = new Date();
      await tx.organization.update({
        where: { id: organizationId },
        data: { deletedAt: at, deletedById: user.userId, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId,
        actor: actorFor(user),
        action: 'organization.delete',
        entity: 'organization',
        entityId: organizationId,
        before: { deletedAt: null },
        after: { deletedAt: at, restorableUntil: restorableUntil(at) },
      });
      const others = await tx.membership.findMany({
        where: { organizationId, status: 'active', userId: { not: user.userId } },
        select: { userId: true },
      });
      if (others.length)
        await this.notifications.notify(tx, {
          organizationId,
          userIds: others.map((o) => o.userId),
          type: 'organization.deleted',
          payload: { organizationId, name: org.name },
        });
      return { deletedAt: at, restorableUntil: restorableUntil(at) };
    });
  }

  /** The owner restores it within 30 days; after that only support can (system admin). */
  restore(user: AuthUser, organizationId: string) {
    return this.db.run({ organizationId, userId: user.userId }, async (tx) => {
      const m = await this.myMembership(tx, user, organizationId, ['active']);
      if (!m.owner || user.viaBot) throw Errors.forbidden('Only an owner can restore it.');
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { deletedAt: true },
      });
      if (!org.deletedAt) throw Errors.conflict('NOT_DELETED', 'It is not deleted.');
      if (restorableUntil(org.deletedAt).getTime() <= Date.now())
        throw Errors.forbidden(
          'The 30 days to restore it have passed. Contact Haydar.Store support to restore it.',
        );
      await tx.organization.update({
        where: { id: organizationId },
        data: { deletedAt: null, deletedById: null, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId,
        actor: actorFor(user),
        action: 'organization.restore',
        entity: 'organization',
        entityId: organizationId,
        before: { deletedAt: org.deletedAt },
        after: { deletedAt: null },
      });
      return { restored: true };
    });
  }

  private async myMembership(
    tx: Tx,
    user: AuthUser,
    organizationId: string,
    statuses: ('active' | 'pending')[],
  ) {
    const m = await tx.membership.findFirst({
      where: { organizationId, userId: user.userId, status: { in: statuses } },
      select: { id: true, status: true, role: true, owner: true },
    });
    if (!m) throw Errors.notFound('Organization');
    return m;
  }
}

async function confirmPassword(tx: Tx, userId: string, password: string): Promise<void> {
  const me = await tx.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!me?.passwordHash)
    throw Errors.validation({
      password: ['Set a password in Settings → Account first, then try again.'],
    });
  if (!(await verifyPassword(me.passwordHash, password)))
    throw Errors.validation({ password: ['Your password is incorrect.'] });
}
