import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { z } from 'zod';
import { AppError, Errors } from '../common/errors';
import { scopeAllows } from '../agents/scopes';
import { adminWorksShifts } from '../common/memberships';
import {
  type AppRequest,
  memberCan,
  ORG_REQUIREMENT,
  type OrgContext,
  type OrgRequirement,
} from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { resolveBotAccess } from './bot-access';
import { resolveEmployeeAccess } from './employee-access';
import { actorFor, BOT_BY_SETTING, BOT_NEVER, type Capability } from './permissions';

const uuid = z.uuid();

/**
 * Global, runs after JwtAuthGuard. For routes marked @RequireOrg / @OptionalOrg it turns the
 * X-Organization-Id header into a verified active membership (the server never trusts the header
 * alone, spec section 12) and checks the permission matrix.
 * - header missing on a RequireOrg route: 400
 * - no active membership in that organization: 404, so other organizations' ids reveal nothing
 * - membership exists but the role lacks the capability: 403 (for employees, some reads follow
 *   the organization's Employee access setting)
 * Membership is read on every request, so role changes apply on the next request (ACC-7).
 */
@Injectable()
export class OrgContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requirement = this.reflector.getAllAndOverride<OrgRequirement | undefined>(
      ORG_REQUIREMENT,
      [context.getHandler(), context.getClass()],
    );
    if (!requirement) return true;
    const req = context.switchToHttp().getRequest<AppRequest>();
    const user = req.user;
    if (!user) throw Errors.unauthenticated();

    // Decided 2026-11-29: an API key belongs to one organization, so the header may be left out;
    // naming another organization finds nothing.
    const header = user.agentKey
      ? (req.header('x-organization-id') ?? user.agentKey.organizationId)
      : req.header('x-organization-id');
    if (user.agentKey && header !== user.agentKey.organizationId) {
      throw Errors.notFound('Organization');
    }
    if (!header) {
      if (requirement.kind === 'optional') return true;
      throw Errors.badRequest('ORGANIZATION_REQUIRED', 'Send the X-Organization-Id header.');
    }
    if (!uuid.safeParse(header).success) {
      throw Errors.badRequest('INVALID_ORGANIZATION_ID', 'X-Organization-Id must be a UUID.');
    }

    const membership = await this.db.run({ organizationId: null, userId: user.userId }, (tx) =>
      tx.membership.findFirst({
        where: { userId: user.userId, organizationId: header, status: 'active' },
        select: {
          id: true,
          role: true,
          owner: true,
          worksShifts: true,
          manager: true,
          organization: {
            select: {
              id: true,
              type: true,
              employeeAccess: true,
              botAccess: true,
              suspendedAt: true,
              deletedAt: true,
            },
          },
        },
      }),
    );
    if (!membership) throw Errors.notFound('Organization');
    // Store platform M5: the system admin suspended this organization.
    if (membership.organization.suspendedAt) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'ORGANIZATION_SUSPENDED',
        'This organization is suspended. Contact support to reopen it.',
      );
    }

    // Decided 2026-12-11 (owner): a deleted organization is closed until it is restored.
    if (membership.organization.deletedAt) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'ORGANIZATION_DELETED',
        'This organization was deleted. Its owner can restore it in Organization management.',
      );
    }

    const memberActor = actorFor(membership.organization.type, membership.role, membership.manager);
    if (user.agentKey && memberActor !== 'org_admin' && memberActor !== 'contractor_admin')
      throw Errors.notFound('Organization');
    // An outside bot acts as the bot: its column of the matrix and the Bot permissions apply.
    // Decided 2026-11-30: in a contractor organization it acts as the contractor admin (so every
    // contractor-side rule and scope applies), minus what a bot may never do.
    const contractorBot = Boolean(user.agentKey) && memberActor === 'contractor_admin';
    const actor = user.agentKey && !contractorBot ? 'bot' : memberActor;
    const worksShifts = user.agentKey
      ? false
      : adminWorksShifts(membership.organization.type, membership);
    const settings = {
      organizationType: membership.organization.type,
      employeeAccess: resolveEmployeeAccess(membership.organization.employeeAccess),
      botAccess: resolveBotAccess(membership.organization.botAccess),
    };
    // Store platform M5: a key limited to some areas of the app stays in them.
    if (
      user.agentKey &&
      !requirement.anyScope &&
      !scopeAllows(user.agentKey.scopes ?? [], requirement.capability)
    ) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'AGENT_SCOPE',
        'This API key is not allowed in this area of the app. The owner can make a key for it.',
      );
    }
    if (
      requirement.capability &&
      (!memberCan(actor, requirement.capability, settings, worksShifts) ||
        (contractorBot && !contractorBotCan(requirement.capability, settings)))
    ) {
      throw Errors.forbidden();
    }

    req.org = {
      organizationId: membership.organization.id,
      membershipId: membership.id,
      role: membership.role,
      actor,
      ...settings,
      owner: membership.owner,
      worksShifts,
    };
    return true;
  }
}

/**
 * Decided 2026-11-30: an outside bot in a contractor organization never does what a bot may never
 * do, and the powers that need a Bot permissions switch stay off (contractors have no such
 * switches).
 */
function contractorBotCan(
  capability: Capability,
  settings: { botAccess: Record<string, boolean> },
): boolean {
  if (BOT_NEVER.has(capability)) return false;
  const key = BOT_BY_SETTING[capability];
  return key ? settings.botAccess[key] === true : true;
}

/**
 * A person's verified context in one organization, built exactly as for a request (without an
 * API key), for work that does not come through HTTP, such as an order typed in Telegram
 * (decided 2026-12-03). Null without an active membership.
 */
export async function membershipContext(
  db: DatabaseService,
  userId: string,
  organizationId: string,
): Promise<OrgContext | null> {
  const membership = await db.run({ organizationId: null, userId }, (tx) =>
    tx.membership.findFirst({
      where: { userId, organizationId, status: 'active' },
      select: {
        id: true,
        role: true,
        owner: true,
        worksShifts: true,
        manager: true,
        organization: { select: { id: true, type: true, employeeAccess: true, botAccess: true } },
      },
    }),
  );
  if (!membership) return null;
  return {
    organizationId: membership.organization.id,
    membershipId: membership.id,
    role: membership.role,
    actor: actorFor(membership.organization.type, membership.role, membership.manager),
    organizationType: membership.organization.type,
    employeeAccess: resolveEmployeeAccess(membership.organization.employeeAccess),
    botAccess: resolveBotAccess(membership.organization.botAccess),
    owner: membership.owner,
    worksShifts: adminWorksShifts(membership.organization.type, membership),
  };
}
