import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { Errors } from '../common/errors';
import { type AuthUser } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type Plan, type Subscription } from '../generated/prisma/client';
import {
  type GrantAccessInput,
  type SetSubscriptionInput,
  type SuspendInput,
  type UpsertPlanInput,
} from './platform-admin.schemas';

/**
 * Store platform M5 (docs/store/DESIGN.md section 10): the system admin's changes. Each one writes
 * the platform access log and, when it touches an organization, an audit entry inside that
 * organization so its owner can see that support changed something.
 */
@Injectable()
export class SupportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly resets: PasswordResetService,
  ) {}

  private run<T>(user: AuthUser, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.platform_admin', 'on', true)`;
      return fn(tx);
    });
  }

  private log(tx: Tx, user: AuthUser, action: string, t: { orgId?: string; userId?: string }) {
    return tx.platformAccessLog.create({
      data: {
        adminUserId: user.userId,
        action,
        targetOrgId: t.orgId ?? null,
        targetUserId: t.userId ?? null,
      },
    });
  }

  private async orgAudit(
    tx: Tx,
    user: AuthUser,
    organizationId: string,
    entry: {
      action: string;
      entity: string;
      entityId: string;
      before?: object | null;
      after?: object | null;
    },
  ) {
    await switchOrganization(tx, organizationId);
    await this.audit.record(tx, {
      organizationId,
      actor: { type: 'user', id: user.userId },
      ...entry,
    });
  }

  presentPlan(p: Plan) {
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      priceMonthly: p.priceMonthly,
      features: p.features as string[],
      active: p.active,
    };
  }

  presentSubscription(s: (Subscription & { plan: Plan }) | null) {
    if (!s)
      return {
        plan: { code: 'beta', name: 'Free beta', priceMonthly: 0 },
        status: 'trial',
        trialEndsAt: null,
        currentPeriodEnd: null,
        note: null,
        version: 0,
      };
    return {
      plan: { code: s.plan.code, name: s.plan.name, priceMonthly: s.plan.priceMonthly },
      status: s.status,
      trialEndsAt: s.trialEndsAt,
      currentPeriodEnd: s.currentPeriodEnd,
      note: s.note,
      version: s.version,
    };
  }

  listPlans(user: AuthUser) {
    return this.run(user, async (tx) => ({
      items: (await tx.plan.findMany({ orderBy: { priceMonthly: 'asc' } })).map((p) =>
        this.presentPlan(p),
      ),
      nextCursor: null,
    }));
  }

  upsertPlan(user: AuthUser, code: string, input: UpsertPlanInput) {
    if (!/^[a-z0-9-]{2,30}$/.test(code))
      throw Errors.validation({ code: ['Use 2 to 30 lowercase letters, digits or dashes.'] });
    return this.run(user, async (tx) => {
      const p = await tx.plan.upsert({
        where: { code },
        create: { code, ...input },
        update: input,
      });
      await this.log(tx, user, 'plan.save', {});
      return this.presentPlan(p);
    });
  }

  setSubscription(user: AuthUser, organizationId: string, input: SetSubscriptionInput) {
    return this.run(user, async (tx) => {
      const org = await tx.organization.findUnique({ where: { id: organizationId } });
      if (!org) throw Errors.notFound('Organization');
      const plan = await tx.plan.findUnique({ where: { code: input.planCode } });
      if (!plan) throw Errors.validation({ planCode: ['Unknown plan.'] });
      const before = await tx.subscription.findUnique({
        where: { organizationId },
        include: { plan: true },
      });
      const data = {
        planId: plan.id,
        status: input.status,
        ...(input.trialEndsAt !== undefined
          ? { trialEndsAt: input.trialEndsAt ? new Date(input.trialEndsAt) : null }
          : {}),
        ...(input.currentPeriodEnd !== undefined
          ? { currentPeriodEnd: input.currentPeriodEnd ? new Date(input.currentPeriodEnd) : null }
          : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
      };
      const after = await tx.subscription.upsert({
        where: { organizationId },
        create: { organizationId, ...data },
        update: { ...data, version: { increment: 1 } },
        include: { plan: true },
      });
      await this.log(tx, user, 'subscription.set', { orgId: organizationId });
      await this.orgAudit(tx, user, organizationId, {
        action: 'subscription.set',
        entity: 'organization',
        entityId: organizationId,
        before: this.presentSubscription(before),
        after: this.presentSubscription(after),
      });
      return this.presentSubscription(after);
    });
  }

  suspend(user: AuthUser, organizationId: string, input: SuspendInput) {
    return this.run(user, async (tx) => {
      const org = await tx.organization.findUnique({ where: { id: organizationId } });
      if (!org) throw Errors.notFound('Organization');
      await switchOrganization(tx, organizationId);
      const suspendedAt = input.suspended ? (org.suspendedAt ?? new Date()) : null;
      await tx.organization.update({
        where: { id: organizationId },
        data: { suspendedAt, version: { increment: 1 } },
      });
      await this.log(tx, user, input.suspended ? 'organization.suspend' : 'organization.resume', {
        orgId: organizationId,
      });
      await this.orgAudit(tx, user, organizationId, {
        action: input.suspended ? 'organization.suspend' : 'organization.resume',
        entity: 'organization',
        entityId: organizationId,
        before: { suspendedAt: org.suspendedAt },
        after: { suspendedAt, reason: input.reason },
      });
      return { suspended: suspendedAt !== null, suspendedAt };
    });
  }

  /** Hands an organization to another of its active admins, e.g. when the owner lost access. */
  transferOwnership(user: AuthUser, organizationId: string, newOwnerId: string) {
    return this.run(user, async (tx) => {
      const members = await tx.membership.findMany({
        where: { organizationId, status: 'active' },
      });
      if (!members.length) throw Errors.notFound('Organization');
      const target = members.find((m) => m.userId === newOwnerId);
      if (!target)
        throw Errors.validation({ userId: ['Choose an active member of this organization.'] });
      if (target.owner) return { ownerId: newOwnerId };
      await switchOrganization(tx, organizationId);
      const old = members.find((m) => m.owner);
      if (old)
        await tx.membership.update({
          where: { id: old.id },
          data: { owner: false, version: { increment: 1 } },
        });
      await tx.membership.update({
        where: { id: target.id },
        data: { owner: true, role: 'admin', version: { increment: 1 } },
      });
      await this.log(tx, user, 'organization.transfer_owner', {
        orgId: organizationId,
        userId: newOwnerId,
      });
      await this.orgAudit(tx, user, organizationId, {
        action: 'membership.owner',
        entity: 'membership',
        entityId: target.id,
        before: { ownerUserId: old?.userId ?? null },
        after: { ownerUserId: newOwnerId },
      });
      return { ownerId: newOwnerId };
    });
  }

  /**
   * Decided 2026-12-11 (owner): support can bring back a deleted organization at any time, also
   * after the owner's 30 days. It shows in search again and its members can open it.
   */
  restoreOrganization(user: AuthUser, organizationId: string, reason: string) {
    return this.run(user, async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { deletedAt: true, deletedById: true },
      });
      if (!org) throw Errors.notFound('Organization');
      if (!org.deletedAt) throw Errors.conflict('NOT_DELETED', 'This organization is not deleted.');
      await switchOrganization(tx, organizationId);
      await tx.organization.update({
        where: { id: organizationId },
        data: { deletedAt: null, deletedById: null, version: { increment: 1 } },
      });
      await this.log(tx, user, 'organization.restore', { orgId: organizationId });
      await this.orgAudit(tx, user, organizationId, {
        action: 'organization.restore',
        entity: 'organization',
        entityId: organizationId,
        before: { deletedAt: org.deletedAt, deletedBy: org.deletedById },
        after: { deletedAt: null, reason, by: 'support' },
      });
      return { restored: true };
    });
  }

  /**
   * Decided 2026-12-11 (owner): after checking who someone is, support gives their account access
   * to an organization as admin or employee, e.g. an owner who lost access. An open request is
   * approved, an active member gets the role, anyone else gets a new active membership.
   * Ownership is changed separately (POST organizations/:id/owner).
   */
  grantAccess(user: AuthUser, organizationId: string, input: GrantAccessInput) {
    return this.run(user, async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { id: true },
      });
      if (!org) throw Errors.notFound('Organization');
      const person = await tx.user.findFirst({
        where: { id: input.userId, deletedAt: null },
        select: { id: true },
      });
      if (!person) throw Errors.validation({ userId: ['Choose an existing account.'] });
      await switchOrganization(tx, organizationId);
      const open = await tx.membership.findFirst({
        where: { organizationId, userId: input.userId, status: { in: ['active', 'pending'] } },
      });
      const now = new Date();
      const membership = open
        ? await tx.membership.update({
            where: { id: open.id },
            data: {
              role: open.owner ? 'admin' : input.role,
              // Support gives admin or staff; a manager is made by the store's own admins.
              manager: false,
              status: 'active',
              ...(open.status === 'pending' ? { decidedById: user.userId, decidedAt: now } : {}),
              version: { increment: 1 },
            },
          })
        : await tx.membership.create({
            data: {
              organizationId,
              userId: input.userId,
              role: input.role,
              status: 'active',
              decidedById: user.userId,
              decidedAt: now,
            },
          });
      await this.log(tx, user, 'organization.grant_access', {
        orgId: organizationId,
        userId: input.userId,
      });
      await this.orgAudit(tx, user, organizationId, {
        action: 'membership.support_access',
        entity: 'membership',
        entityId: membership.id,
        before: open ? { status: open.status, role: open.role } : null,
        after: { status: 'active', role: membership.role, reason: input.reason, by: 'support' },
      });
      return { membershipId: membership.id, role: membership.role, status: membership.status };
    });
  }

  /** Ends every session of an account (a lost phone, a shared password). */
  signOutEverywhere(user: AuthUser, userId: string) {
    return this.run(user, async (tx) => {
      const person = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!person) throw Errors.notFound('User');
      const ended = await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.log(tx, user, 'user.sign_out_everywhere', { userId });
      return { sessionsEnded: ended.count };
    });
  }

  /** Sends the person the usual "Forgot password" email. */
  async sendPasswordReset(user: AuthUser, userId: string) {
    const email = await this.run(user, async (tx) => {
      const person = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
      if (!person) throw Errors.notFound('User');
      if (!person.email)
        throw Errors.unprocessable(
          'NO_EMAIL',
          'This account has no email; it signs in with Telegram.',
        );
      await this.log(tx, user, 'user.password_reset', { userId });
      return person.email;
    });
    await this.resets.request(email);
    return { sent: true };
  }
}
