import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Prisma } from '../generated/prisma/client';
import { defaultRule, type NoticeRule, type NoticeRules, noticeTypesFor } from './catalog';

export interface SettingsInput {
  version: number;
  rules: NoticeRules;
}

/**
 * Decided 2026-12-10 (owner): Settings → Notifications. Each notification type, with who gets it
 * (admins, employees, named people) and where (in the app, on Telegram). Saving replaces every
 * rule of the organization; a type left out goes back to how it was always sent.
 */
@Injectable()
export class NotificationSettingsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  get(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const [setting, members] = await Promise.all([
        tx.notificationSetting.findUnique({ where: { organizationId: org.organizationId } }),
        tx.membership.findMany({
          where: { organizationId: org.organizationId, status: 'active', removedAt: null },
          select: { userId: true, role: true, user: { select: { name: true } } },
        }),
      ]);
      const rules = (setting?.rules ?? {}) as unknown as NoticeRules;
      return {
        version: setting?.version ?? 0,
        types: noticeTypesFor(org.organizationType).map((n) => ({
          type: n.type,
          group: n.group,
          audience: n.audience,
          employees: n.employees,
          custom: Boolean(rules[n.type]),
          rule: rules[n.type] ?? defaultRule(n),
          usual: defaultRule(n),
        })),
        people: members
          .map((m) => ({ userId: m.userId, name: m.user.name, role: m.role }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  }

  save(user: AuthUser, org: OrgContext, input: SettingsInput) {
    return this.db
      .run(dbContext(user, org), async (tx) => {
        const types = new Map(noticeTypesFor(org.organizationType).map((n) => [n.type, n]));
        const members = await tx.membership.findMany({
          where: { organizationId: org.organizationId, status: 'active', removedAt: null },
          select: { userId: true, role: true },
        });
        const roleOf = new Map(members.map((m) => [m.userId, m.role]));
        const errors: string[] = [];
        const clean: NoticeRules = {};
        for (const [type, rule] of Object.entries(input.rules)) {
          const n = types.get(type);
          if (!n) {
            errors.push(`${type}: not a notification of this organization.`);
            continue;
          }
          if (!n.employees && (rule.employee.app || rule.employee.telegram))
            errors.push(`${type}: only admins can get this one.`);
          for (const id of rule.people) {
            const role = roleOf.get(id);
            if (!role) errors.push(`${type}: ${id} is not an active member.`);
            else if (role === 'employee' && !n.employees)
              errors.push(`${type}: only admins can get this one.`);
          }
          clean[type] = {
            admin: rule.admin,
            employee: rule.employee,
            people: [...new Set(rule.people)],
          } satisfies NoticeRule;
        }
        if (errors.length) throw Errors.validation({ rules: [...new Set(errors)] });
        const before = await tx.notificationSetting.findUnique({
          where: { organizationId: org.organizationId },
        });
        if ((before?.version ?? 0) !== input.version) throw Errors.versionConflict();
        const rules = clean as unknown as Prisma.InputJsonObject;
        if (before) {
          const result = await tx.notificationSetting.updateMany({
            where: { organizationId: org.organizationId, version: input.version },
            data: { rules, version: { increment: 1 }, updatedById: user.userId },
          });
          if (result.count !== 1) throw Errors.versionConflict();
        } else {
          await tx.notificationSetting.create({
            data: { organizationId: org.organizationId, rules, updatedById: user.userId },
          });
        }
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'notification_settings.update',
          entity: 'organization',
          entityId: org.organizationId,
          before: { rules: before?.rules ?? {} },
          after: { rules: clean },
        });
      })
      .then(() => this.get(user, org));
  }
}
