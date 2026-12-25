import { createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { translate } from '../common/i18n';
import { createMembershipOnce } from '../common/memberships';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { MailService } from '../mail/mail.service';
import { type AcceptInviteInput, type InviteMemberInput } from './members.schemas';
import { assertManagerFits, MembersService, ownerOnly } from './members.service';

/** An emailed invite works this long, and once. */
export const INVITE_DAYS = 14;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

type InviteRow = {
  id: string;
  email: string;
  role: 'admin' | 'employee';
  manager: boolean;
  invitedById: string;
  expiresAt: Date;
  createdAt: Date;
  version: number;
};

function present(row: InviteRow) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    manager: row.manager,
    invitedBy: row.invitedById,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    version: row.version,
  };
}

const roleWords = (m: { role: 'admin' | 'employee'; manager?: boolean }) =>
  m.role === 'admin' ? 'an admin' : m.manager ? 'a manager' : 'a staff member';

const invalid = () =>
  Errors.unprocessable(
    'INVITE_INVALID',
    'This invite has expired, was cancelled or was already used. Ask for a new one.',
  );

/**
 * Decided 2026-12-12 (owner): on the Staff page an owner or admin adds a person by email and
 * picks the role. An email that already has an account is added at once (the same rules as
 * POST /members: only owners add admins). An email without one gets an invite: a one-time link is
 * emailed, and whoever opens it and signs up or in with that same email joins with that role.
 * Opening the link proves the inbox is theirs; accounts are not email-verified, so an invite never
 * attaches by email alone. Only the token's SHA-256 hash is stored. Every step is audited.
 */
@Injectable()
export class InvitesService {
  private readonly logger = new Logger(InvitesService.name);
  private readonly config = env();

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly members: MembersService,
  ) {}

  async invite(user: AuthUser, org: OrgContext, input: InviteMemberInput) {
    if (input.role === 'admin') ownerOnly(user, org);
    assertManagerFits(org, input.role, input.manager);
    const ctx = dbContext(user, org);
    const { person, inviter, organization } = await this.db.run(ctx, async (tx) => ({
      person: await tx.user.findUnique({
        where: { email: input.email },
        select: { id: true, name: true, locale: true },
      }),
      inviter: await tx.user.findUniqueOrThrow({
        where: { id: user.userId },
        select: { name: true, locale: true },
      }),
      organization: await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { name: true },
      }),
    }));

    if (person) {
      const member = await this.members.create(user, org, input);
      await this.send({
        to: input.email,
        subject: translate('You were added to {org} on Haydar Systems', person.locale, {
          org: organization.name,
        }),
        text: translate(
          'Hello {person},\n\n{name} added you to {org} on Haydar Systems as {role}. Sign in to start. If you belong to more than one organization, switch to {org} at the top of the app.',
          person.locale,
          {
            person: person.name,
            name: inviter.name,
            org: organization.name,
            role: translate(roleWords(input), person.locale),
          },
        ),
      });
      return { result: 'added' as const, member, invite: null };
    }

    const token = randomBytes(24).toString('base64url');
    const row = await this.db.run(ctx, async (tx) => {
      const now = new Date();
      // One invite per email works at a time: sending again replaces the earlier link.
      const earlier = await tx.organizationInvite.findMany({
        where: {
          organizationId: org.organizationId,
          email: input.email,
          acceptedAt: null,
          revokedAt: null,
        },
        select: { id: true },
      });
      if (earlier.length) {
        await tx.organizationInvite.updateMany({
          where: { id: { in: earlier.map((e) => e.id) }, acceptedAt: null, revokedAt: null },
          data: { revokedAt: now, revokedById: user.userId, version: { increment: 1 } },
        });
      }
      const created = await tx.organizationInvite.create({
        data: {
          organizationId: org.organizationId,
          email: input.email,
          role: input.role,
          manager: input.manager ?? false,
          tokenHash: hash(token),
          invitedById: user.userId,
          expiresAt: new Date(now.getTime() + INVITE_DAYS * 86_400_000),
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'organization_invite.create',
        entity: 'organization_invite',
        entityId: created.id,
        before: earlier.length ? { replaced: earlier.map((e) => e.id) } : null,
        after: { ...created, tokenHash: undefined },
      });
      return created;
    });
    const link = `${this.siteOrigin()}/join?org=${org.organizationId}&invite=${token}`;
    await this.send({
      to: input.email,
      subject: translate('You are invited to {org} on Haydar Systems', inviter.locale, {
        org: organization.name,
      }),
      text: translate(
        'Hello,\n\n{name} invited you to join {org} on Haydar Systems as {role}. To accept, open this link within {days} days, then sign up or sign in with this email address:\n\n{link}\n\nIf you did not expect this, ignore this email.',
        inviter.locale,
        {
          name: inviter.name,
          org: organization.name,
          role: translate(roleWords(input), inviter.locale),
          days: String(INVITE_DAYS),
          link,
        },
      ),
    });
    return { result: 'invited' as const, member: null, invite: present(row) };
  }

  /** Invites still waiting: not accepted, not cancelled, not expired. Newest first. */
  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.organizationInvite.findMany({
        where: {
          organizationId: org.organizationId,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        orderBy: { createdAt: 'desc' },
      });
      return { items: rows.map(present) };
    });
  }

  /** Cancel an invite; its link stops working. Only owners cancel an admin invite. */
  revoke(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.organizationInvite.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Invite');
      if (before.role === 'admin') ownerOnly(user, org);
      if (before.acceptedAt || before.revokedAt) {
        throw Errors.conflict('INVITE_CLOSED', 'This invite was already used or cancelled.');
      }
      const result = await tx.organizationInvite.updateMany({
        where: { id, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: user.userId, version: { increment: 1 } },
      });
      if (result.count !== 1) {
        throw Errors.conflict('INVITE_CLOSED', 'This invite was already used or cancelled.');
      }
      const after = await tx.organizationInvite.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'organization_invite.revoke',
        entity: 'organization_invite',
        entityId: id,
        before: { revoked: false },
        after: { revoked: true },
      });
      return present(after);
    });
  }

  /**
   * The person who opened an emailed invite joins, signed in with the email it was sent to. An
   * open request of theirs to join is approved with the invite's role; a current member is told
   * they already belong.
   */
  accept(user: AuthUser, organizationId: string, input: AcceptInviteInput) {
    if (user.agentKey || user.viaBot) throw Errors.forbidden();
    return this.db.run({ organizationId, userId: user.userId }, async (tx) => {
      const invite = await tx.organizationInvite.findUnique({
        where: { tokenHash: hash(input.token) },
      });
      const now = new Date();
      if (
        !invite ||
        invite.organizationId !== organizationId ||
        invite.acceptedAt ||
        invite.revokedAt ||
        invite.expiresAt <= now
      ) {
        throw invalid();
      }
      const organization = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, name: true, type: true, deletedAt: true },
      });
      if (!organization || organization.deletedAt) throw invalid();
      const me = await tx.user.findUniqueOrThrow({
        where: { id: user.userId },
        select: { email: true },
      });
      if (!me.email || me.email.toLowerCase() !== invite.email.toLowerCase()) {
        throw Errors.unprocessable(
          'INVITE_OTHER_EMAIL',
          'This invite was sent to another email address. Sign in with that email, or ask for a new invite.',
        );
      }
      const open = await tx.membership.findFirst({
        where: { organizationId, userId: user.userId, status: { in: ['pending', 'active'] } },
      });
      if (open?.status === 'active') {
        throw Errors.conflict(
          'ALREADY_IN_ORGANIZATION',
          'You already belong to this organization.',
        );
      }
      const claimed = await tx.organizationInvite.updateMany({
        where: { id: invite.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: now, acceptedById: user.userId, version: { increment: 1 } },
      });
      if (claimed.count !== 1) throw invalid();

      let membership;
      if (open) {
        // Their own request to join was waiting: the invite approves it.
        const result = await tx.membership.updateMany({
          where: { id: open.id, status: 'pending' },
          data: {
            status: 'active',
            role: invite.role,
            manager: invite.manager,
            decidedById: invite.invitedById,
            decidedAt: now,
            version: { increment: 1 },
          },
        });
        if (result.count !== 1) throw invalid();
        membership = await tx.membership.findUniqueOrThrow({ where: { id: open.id } });
        await this.audit.record(tx, {
          organizationId,
          actor: actorFor(user),
          action: 'membership.approve',
          entity: 'membership',
          entityId: open.id,
          before: open,
          after: { ...membership, inviteId: invite.id },
        });
      } else {
        membership = await createMembershipOnce(
          () =>
            tx.membership.create({
              data: {
                organizationId,
                userId: user.userId,
                role: invite.role,
                manager: invite.manager,
                status: 'active',
                decidedById: invite.invitedById,
                decidedAt: now,
              },
            }),
          'you',
        );
        await this.audit.record(tx, {
          organizationId,
          actor: actorFor(user),
          action: 'membership.create',
          entity: 'membership',
          entityId: membership.id,
          after: { ...membership, inviteId: invite.id },
        });
      }
      await this.audit.record(tx, {
        organizationId,
        actor: actorFor(user),
        action: 'organization_invite.accept',
        entity: 'organization_invite',
        entityId: invite.id,
        before: { acceptedAt: null },
        after: { acceptedAt: now, membershipId: membership.id },
      });
      return {
        organization: { id: organization.id, name: organization.name, type: organization.type },
        membership: { id: membership.id, role: membership.role, status: membership.status },
      };
    });
  }

  /** The store app's own address (the invite link opens its join page). */
  private siteOrigin(): string {
    // As for bank-SMS links: STORE_APP_URL may end in /store, the join page is at the site's root.
    return this.config.STORE_APP_URL.replace(/\/$/, '').replace(/\/store$/, '');
  }

  private async send(mail: { to: string; subject: string; text: string }) {
    try {
      await this.mail.send(mail);
    } catch (error) {
      // The person is added or invited either way; the admin can send the invite again.
      this.logger.error(`Invite email failed: ${(error as Error).message}`);
    }
  }
}
