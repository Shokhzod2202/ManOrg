import { Injectable } from '@nestjs/common';
import { Errors } from '../common/errors';
import { pageArgs, toPage } from '../common/pagination';
import { type AuthUser } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { SupportService } from './support.service';
import { type Tx } from '../database/prisma-client';
import { TYPE_LABEL } from '../common/org-types';
import {
  type ListAccessLogInput,
  type ListOrganizationsInput,
  type ListUsersInput,
} from './platform-admin.schemas';

/**
 * Store platform M0: the system admin's read-only view of every organization and account
 * (docs/store/DESIGN.md). Each detail view writes one platform_access_log row. Nothing here
 * changes customer data; support actions come in a later step.
 */
@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly db: DatabaseService,
    private readonly support: SupportService,
  ) {}

  /** Runs in system admin mode: the database's platform-admin policies apply to this transaction. */
  private run<T>(user: AuthUser, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.platform_admin', 'on', true)`;
      return fn(tx);
    });
  }

  private log(tx: Tx, user: AuthUser, action: string, target: { orgId?: string; userId?: string }) {
    return tx.platformAccessLog.create({
      data: {
        adminUserId: user.userId,
        action,
        targetOrgId: target.orgId ?? null,
        targetUserId: target.userId ?? null,
      },
    });
  }

  me(user: AuthUser) {
    return this.run(user, async (tx) => {
      const [admin, person] = await Promise.all([
        tx.platformAdmin.findUniqueOrThrow({ where: { userId: user.userId } }),
        tx.user.findUniqueOrThrow({ where: { id: user.userId }, select: { name: true } }),
      ]);
      return { userId: user.userId, name: person.name, role: admin.role };
    });
  }

  overview(user: AuthUser) {
    return this.run(user, async (tx) => {
      // Store platform M5: sign-ups in the last 30 days and suspended organizations, for the console.
      const since = new Date(Date.now() - 30 * 86_400_000);
      const [byType, users, newOrganizations30d, newUsers30d, suspended] = await Promise.all([
        tx.organization.groupBy({ by: ['type'], _count: { _all: true } }),
        tx.user.count({ where: { deletedAt: null } }),
        tx.organization.count({ where: { createdAt: { gte: since } } }),
        tx.user.count({ where: { deletedAt: null, createdAt: { gte: since } } }),
        tx.organization.count({ where: { suspendedAt: { not: null } } }),
      ]);
      const organizations = { provider: 0, contractor: 0, distributor: 0 };
      for (const row of byType) organizations[row.type] = row._count._all;
      return { organizations, users, newOrganizations30d, newUsers30d, suspended };
    });
  }

  listOrganizations(user: AuthUser, input: ListOrganizationsInput) {
    return this.run(user, async (tx) => {
      const rows = await tx.organization.findMany({
        where: {
          ...(input.q ? { name: { contains: input.q, mode: 'insensitive' as const } } : {}),
          ...(input.type ? { type: input.type } : {}),
          ...(input.status === 'deleted' ? { deletedAt: { not: null } } : {}),
          ...(input.status === 'suspended' ? { suspendedAt: { not: null }, deletedAt: null } : {}),
          ...(input.status === 'active' ? { suspendedAt: null, deletedAt: null } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          type: true,
          timezone: true,
          createdAt: true,
          suspendedAt: true,
          deletedAt: true,
          memberships: {
            where: { status: 'active' },
            select: { owner: true, user: { select: { id: true, name: true, email: true } } },
          },
        },
        ...pageArgs(input),
      });
      return toPage(rows, input, (o) => {
        const owner = o.memberships.find((m) => m.owner)?.user ?? null;
        return {
          id: o.id,
          name: o.name,
          type: o.type,
          typeLabel: TYPE_LABEL[o.type],
          timezone: o.timezone,
          createdAt: o.createdAt,
          suspendedAt: o.suspendedAt,
          deletedAt: o.deletedAt,
          activeMembers: o.memberships.length,
          owner,
        };
      });
    });
  }

  getOrganization(user: AuthUser, id: string) {
    return this.run(user, async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          type: true,
          timezone: true,
          latitude: true,
          longitude: true,
          orderCutoffTime: true,
          createdAt: true,
          address: true,
          phone: true,
          contactEmail: true,
          suspendedAt: true,
          deletedAt: true,
          subscription: { include: { plan: true } },
          memberships: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              role: true,
              status: true,
              owner: true,
              createdAt: true,
              user: { select: { id: true, name: true, email: true } },
            },
          },
          contractorLinksAsBakery: {
            select: {
              id: true,
              status: true,
              contractor: { select: { id: true, name: true, type: true } },
            },
          },
          contractorLinksAsBuyer: {
            select: {
              id: true,
              status: true,
              bakery: { select: { id: true, name: true, type: true } },
            },
          },
        },
      });
      if (!org) throw Errors.notFound('Organization');
      await this.log(tx, user, 'organization.view', { orgId: org.id });
      return {
        id: org.id,
        name: org.name,
        type: org.type,
        typeLabel: TYPE_LABEL[org.type],
        timezone: org.timezone,
        latitude: org.latitude === null ? null : Number(org.latitude),
        longitude: org.longitude === null ? null : Number(org.longitude),
        orderCutoffTime: org.orderCutoffTime,
        createdAt: org.createdAt,
        address: org.address,
        phone: org.phone,
        contactEmail: org.contactEmail,
        suspendedAt: org.suspendedAt,
        deletedAt: org.deletedAt,
        subscription: this.support.presentSubscription(org.subscription),
        members: org.memberships.map((m) => ({
          id: m.id,
          role: m.role,
          status: m.status,
          owner: m.owner,
          joinedAt: m.createdAt,
          user: m.user,
        })),
        sellsTo: org.contractorLinksAsBakery.map((l) => ({
          linkId: l.id,
          status: l.status,
          organization: l.contractor,
        })),
        buysFrom: org.contractorLinksAsBuyer.map((l) => ({
          linkId: l.id,
          status: l.status,
          organization: l.bakery,
        })),
      };
    });
  }

  listUsers(user: AuthUser, input: ListUsersInput) {
    return this.run(user, async (tx) => {
      const rows = await tx.user.findMany({
        where: input.q
          ? {
              OR: [
                { name: { contains: input.q, mode: 'insensitive' as const } },
                { email: { contains: input.q, mode: 'insensitive' as const } },
              ],
            }
          : {},
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          email: true,
          createdAt: true,
          deletedAt: true,
          telegramLink: { select: { userId: true } },
          memberships: { where: { status: 'active' }, select: { id: true } },
        },
        ...pageArgs(input),
      });
      return toPage(rows, input, (u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        createdAt: u.createdAt,
        deleted: u.deletedAt !== null,
        telegramLinked: u.telegramLink !== null,
        activeOrganizations: u.memberships.length,
      }));
    });
  }

  getUser(user: AuthUser, id: string) {
    return this.run(user, async (tx) => {
      const person = await tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          email: true,
          locale: true,
          createdAt: true,
          deletedAt: true,
          passwordHash: true,
          telegramLink: { select: { userId: true } },
          memberships: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              role: true,
              status: true,
              owner: true,
              organization: { select: { id: true, name: true, type: true } },
            },
          },
        },
      });
      if (!person) throw Errors.notFound('User');
      await this.log(tx, user, 'user.view', { userId: person.id });
      return {
        id: person.id,
        name: person.name,
        email: person.email,
        locale: person.locale,
        createdAt: person.createdAt,
        deleted: person.deletedAt !== null,
        // Never the hash itself: only whether email sign-in is set up.
        hasPassword: person.passwordHash !== null,
        telegramLinked: person.telegramLink !== null,
        memberships: person.memberships.map((m) => ({
          ...m,
          organization: { ...m.organization, typeLabel: TYPE_LABEL[m.organization.type] },
        })),
      };
    });
  }

  listAccessLog(user: AuthUser, input: ListAccessLogInput) {
    return this.run(user, async (tx) => {
      const rows = await tx.platformAccessLog.findMany({
        where: input.organization_id ? { targetOrgId: input.organization_id } : {},
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          action: true,
          createdAt: true,
          admin: { select: { id: true, name: true } },
          targetOrg: { select: { id: true, name: true } },
          targetUser: { select: { id: true, name: true } },
        },
        ...pageArgs(input),
      });
      return toPage(rows, input, (r) => r);
    });
  }
}
