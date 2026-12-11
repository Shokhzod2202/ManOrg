import { isSeller, TYPE_LABEL } from '../common/org-types';
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import {
  assertNotInOrganization,
  assertReapplyAllowed,
  createMembershipOnce,
} from '../common/memberships';
import { pageArgs, toPage } from '../common/pagination';
import { type AuthUser, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { env } from '../config/env';
import { type OrganizationType } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  type CreateOrganizationInput,
  type SearchOrganizationsInput,
} from './organizations.schemas';

const poolFields = { id: true, name: true, type: true } as const;

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Spec section 9: a new application notifies the provider's admins. */
  private async notifyNewApplication(
    tx: Tx,
    providerId: string,
    applicationId: string,
    kind: 'employee' | 'contractor',
    name: string,
  ) {
    // The applicant is not a member yet; the notification is written in the provider's organization.
    await switchOrganization(tx, providerId);
    await this.notifications.notify(tx, {
      organizationId: providerId,
      userIds: await this.notifications.admins(tx, providerId),
      type: 'application.created',
      // Decided 2026-11-29: who applied, so the notice says it before it is opened.
      payload: { applicationId, kind, name },
    });
  }

  /** ACC-3: the searchable account pool. Only id, name and type are public. */
  /**
   * Decided 2026-12-11 (owner): finding an organization to join shows its public details only:
   * name and kind for every organization, and the address and description it shows in the
   * directory when it is listed there. Deleted and suspended organizations are not found. The
   * person's own membership or request is shown so the list says "Member" or "Requested".
   */
  search(user: AuthUser, input: SearchOrganizationsInput) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const rows = await tx.organization.findMany({
        where: {
          deletedAt: null,
          suspendedAt: null,
          ...(input.q ? { name: { contains: input.q, mode: 'insensitive' as const } } : {}),
          ...(input.type ? { type: input.type } : {}),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: {
          ...poolFields,
          directoryListed: true,
          address: true,
          description: true,
        },
        ...pageArgs(input),
      });
      const mine = await tx.membership.findMany({
        where: {
          userId: user.userId,
          organizationId: { in: rows.map((r) => r.id) },
          status: { in: ['active', 'pending'] },
        },
        select: { organizationId: true, status: true },
      });
      const status = new Map(mine.map((m) => [m.organizationId, m.status]));
      return toPage(rows, input, (r) => ({
        id: r.id,
        name: r.name,
        type: r.type,
        typeLabel: TYPE_LABEL[r.type],
        address: r.directoryListed ? r.address : null,
        description: r.directoryListed ? r.description : null,
        myStatus: status.get(r.id) ?? null,
      }));
    });
  }

  /** ACC-4: the creator becomes the first admin. */
  create(user: AuthUser, input: CreateOrganizationInput) {
    const organizationId = randomUUID();
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const org = await tx.organization.create({
        data: {
          id: organizationId,
          name: input.name,
          type: input.type,
          timezone: input.timezone ?? env().APP_TIMEZONE_DEFAULT,
          latitude: input.latitude ?? null,
          longitude: input.longitude ?? null,
          createdById: user.userId,
        },
      });
      await switchOrganization(tx, org.id);
      const membership = await createMembershipOnce(
        () =>
          tx.membership.create({
            // The creator is the owner (decided 2026-11-26).
            data: {
              organizationId: org.id,
              userId: user.userId,
              role: 'admin',
              status: 'active',
              owner: true,
            },
          }),
        'you',
      );
      await this.audit.record(tx, {
        organizationId: org.id,
        actor: actorFor(user),
        action: 'organization.create',
        entity: 'organization',
        entityId: org.id,
        after: org,
      });
      await this.audit.record(tx, {
        organizationId: org.id,
        actor: actorFor(user),
        action: 'membership.create',
        entity: 'membership',
        entityId: membership.id,
        after: membership,
      });
      return {
        organization: {
          id: org.id,
          name: org.name,
          type: org.type,
          timezone: org.timezone,
          version: org.version,
        },
        membership: { id: membership.id, role: membership.role, status: membership.status },
      };
    });
  }

  /**
   * ACC-5 / ACC-6. Without an organization context a user applies to join an organization (a
   * bakery or, decided 2026-11-29, a contractor) as an employee. With a contractor organization's context, its admin applies for that contractor to
   * buy from the bakery.
   */
  apply(user: AuthUser, org: OrgContext | undefined, targetId: string) {
    return this.db.run(
      { organizationId: org?.organizationId ?? null, userId: user.userId },
      async (tx) => {
        const target = await tx.organization.findUnique({
          where: { id: targetId },
          select: { ...poolFields, deletedAt: true },
        });
        // Decided 2026-12-11 (owner): a deleted organization takes no requests.
        if (!target || target.deletedAt) throw Errors.notFound('Organization');
        // Decided 2026-11-29: people apply to work at any organization; only bakeries take
        // contractors as buyers.
        if (org) {
          if (!isSeller(target.type)) {
            throw Errors.unprocessable(
              'PROVIDERS_ONLY',
              'Only a producer or a distributor takes stores as buyers.',
            );
          }
          return this.applyAsContractor(tx, user, org, target);
        }
        return this.applyAsEmployee(tx, user, target);
      },
    );
  }

  private async applyAsEmployee(
    tx: Tx,
    user: AuthUser,
    target: { id: string; name: string; type: OrganizationType },
  ) {
    await assertNotInOrganization(tx, user.userId, target.id, 'you');
    const lastRejected = await tx.membership.findFirst({
      where: { userId: user.userId, organizationId: target.id, status: 'rejected' },
      orderBy: { decidedAt: 'desc' },
      select: { decidedAt: true },
    });
    assertReapplyAllowed(lastRejected?.decidedAt);
    const membership = await createMembershipOnce(
      () =>
        tx.membership.create({
          data: {
            organizationId: target.id,
            userId: user.userId,
            role: 'employee',
            status: 'pending',
          },
        }),
      'you',
    );
    // The applicant is not in the organization yet, so the entry is account-level.
    await this.audit.record(tx, {
      organizationId: null,
      actor: actorFor(user),
      action: 'membership.apply',
      entity: 'membership',
      entityId: membership.id,
      after: membership,
    });
    const applicant = await tx.user.findUnique({
      where: { id: user.userId },
      select: { name: true },
    });
    await this.notifyNewApplication(
      tx,
      target.id,
      membership.id,
      'employee',
      applicant?.name ?? '',
    );
    return {
      id: membership.id,
      kind: 'employee' as const,
      status: membership.status,
      organization: target,
      createdAt: membership.createdAt,
    };
  }

  private async applyAsContractor(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    target: { id: string; name: string; type: OrganizationType },
  ) {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Only a store organization can apply to buy from a provider.');
    }
    const existing = await tx.contractorLink.findFirst({
      where: {
        organizationId: target.id,
        contractorOrgId: org.organizationId,
        status: { in: ['pending', 'approved'] },
      },
      select: { status: true },
    });
    if (existing) {
      throw Errors.conflict(
        existing.status === 'approved' ? 'ALREADY_LINKED' : 'ALREADY_APPLIED',
        existing.status === 'approved'
          ? 'Your organization is already approved by this bakery.'
          : 'Your organization has already applied to this bakery.',
      );
    }
    const lastRejected = await tx.contractorLink.findFirst({
      where: { organizationId: target.id, contractorOrgId: org.organizationId, status: 'rejected' },
      orderBy: { decidedAt: 'desc' },
      select: { decidedAt: true },
    });
    assertReapplyAllowed(lastRejected?.decidedAt);
    const link = await tx.contractorLink.create({
      data: {
        organizationId: target.id,
        contractorOrgId: org.organizationId,
        status: 'pending',
        requestedById: user.userId,
      },
    });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'contractor_link.apply',
      entity: 'contractor_link',
      entityId: link.id,
      after: link,
    });
    const buyer = await tx.organization.findUnique({
      where: { id: org.organizationId },
      select: { name: true },
    });
    await this.notifyNewApplication(tx, target.id, link.id, 'contractor', buyer?.name ?? '');
    return {
      id: link.id,
      kind: 'contractor' as const,
      status: link.status,
      organization: target,
      createdAt: link.createdAt,
    };
  }
}
