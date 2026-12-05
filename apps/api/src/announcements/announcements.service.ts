import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Errors } from '../common/errors';
import { pageArgs, toPage, type Pagination } from '../common/pagination';
import { type AuthUser } from '../common/request-context';
import { localTime } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import {
  type Announcement,
  type MembershipRole,
  type OrganizationType,
} from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  type Audience,
  type CreateAnnouncementInput,
  type UpdateAnnouncementInput,
} from '../platform-admin/platform-admin.schemas';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const CHANNELS = ['in_app', 'push', 'telegram'] as const;
export const consentSchema = z.strictObject({
  channel: z.enum(CHANNELS),
  consented: z.boolean(),
  nightOk: z.boolean().optional(),
});
export type ConsentInput = z.infer<typeof consentSchema>;

interface Member {
  userId: string;
  role: MembershipRole;
  owner: boolean;
  organizationId: string;
  orgType: OrganizationType;
}

/** Whether one membership falls in an announcement's audience. Empty filters mean everyone. */
export function inAudience(a: Audience, m: Member): boolean {
  if (a.orgTypes?.length && !a.orgTypes.includes(m.orgType)) return false;
  if (a.roles?.length && !a.roles.includes(m.role)) return false;
  if (a.ownersOnly && !m.owner) return false;
  if (a.organizationIds?.length && !a.organizationIds.includes(m.organizationId)) return false;
  return true;
}

/** Korean rules for ads (design section 10): no ads 21:00 to 08:00 without separate consent. */
export function isNight(now: Date, timeZone = 'Asia/Seoul'): boolean {
  const t = localTime(timeZone, now);
  return t >= '21:00' || t < '08:00';
}

/**
 * Store platform M5 (decided 2026-12-04, design section 10): notices and ads from the system
 * admin. Notices reach everyone in the audience. Ads reach only people who opted in on that
 * channel, carry the "(광고)" label, and never go out at night without separate consent.
 */
@Injectable()
export class AnnouncementsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  private admin<T>(user: AuthUser, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.platform_admin', 'on', true)`;
      return fn(tx);
    });
  }

  present(a: Announcement) {
    return {
      id: a.id,
      kind: a.kind as 'notice' | 'ad',
      title: a.title,
      /** Ads always say so (Korean rules): the label is added here, not left to the writer. */
      label: a.kind === 'ad' ? '(광고)' : null,
      body: a.body,
      linkUrl: a.linkUrl,
      audience: a.audience as Audience,
      channels: a.channels,
      status: a.status as 'draft' | 'published' | 'withdrawn',
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      sentAt: a.sentAt,
      version: a.version,
    };
  }

  // ---------------------------------------------------------------- system admin

  list(user: AuthUser, p: Pagination) {
    return this.admin(user, async (tx) => {
      const rows = await tx.announcement.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(p),
      });
      return toPage(rows, p, (a) => this.present(a));
    });
  }

  create(user: AuthUser, input: CreateAnnouncementInput) {
    return this.admin(user, async (tx) => {
      const a = await tx.announcement.create({
        data: {
          kind: input.kind,
          title: input.title,
          body: input.body,
          linkUrl: input.linkUrl ?? null,
          audience: input.audience,
          channels: input.channels,
          ...(input.startsAt ? { startsAt: new Date(input.startsAt) } : {}),
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
          createdById: user.userId,
        },
      });
      await tx.platformAccessLog.create({
        data: { adminUserId: user.userId, action: 'announcement.create' },
      });
      return this.present(a);
    });
  }

  update(user: AuthUser, id: string, version: number, input: UpdateAnnouncementInput) {
    return this.admin(user, async (tx) => {
      const before = await tx.announcement.findUnique({ where: { id } });
      if (!before) throw Errors.notFound('Announcement');
      if (before.sentAt && (input.channels || input.audience || input.kind))
        throw Errors.unprocessable(
          'ALREADY_SENT',
          'It has been sent; withdraw it and write a new one to change who gets it.',
        );
      const result = await tx.announcement.updateMany({
        where: { id, version },
        data: {
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.body !== undefined ? { body: input.body } : {}),
          ...(input.linkUrl !== undefined ? { linkUrl: input.linkUrl } : {}),
          ...(input.audience !== undefined ? { audience: input.audience } : {}),
          ...(input.channels !== undefined ? { channels: input.channels } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.startsAt !== undefined ? { startsAt: new Date(input.startsAt) } : {}),
          ...(input.endsAt !== undefined
            ? { endsAt: input.endsAt ? new Date(input.endsAt) : null }
            : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      await tx.platformAccessLog.create({
        data: {
          adminUserId: user.userId,
          action: input.status ? `announcement.${input.status}` : 'announcement.update',
        },
      });
      return this.present(await tx.announcement.findUniqueOrThrow({ where: { id } }));
    });
  }

  stats(user: AuthUser, id: string) {
    return this.admin(user, async (tx) => {
      const a = await tx.announcement.findUnique({ where: { id } });
      if (!a) throw Errors.notFound('Announcement');
      const [seen, clicked, dismissed] = await Promise.all([
        tx.announcementReceipt.count({ where: { announcementId: id, seenAt: { not: null } } }),
        tx.announcementReceipt.count({ where: { announcementId: id, clickedAt: { not: null } } }),
        tx.announcementReceipt.count({ where: { announcementId: id, dismissedAt: { not: null } } }),
      ]);
      return { id, seen, clicked, dismissed, messagesSent: a.sentCount };
    });
  }

  // ---------------------------------------------------------------- people

  private async membersOf(tx: Tx, userId: string): Promise<Member[]> {
    const rows = await tx.membership.findMany({
      where: { userId, status: 'active' },
      select: {
        userId: true,
        role: true,
        owner: true,
        organizationId: true,
        organization: { select: { type: true } },
      },
    });
    return rows.map((r) => ({ ...r, orgType: r.organization.type }));
  }

  private async consented(
    tx: Tx,
    userId: string,
    channel: string,
  ): Promise<{ ok: boolean; nightOk: boolean }> {
    const c = await tx.marketingConsent.findUnique({
      where: { userId_channel: { userId, channel } },
    });
    return { ok: Boolean(c?.consentedAt && !c.withdrawnAt), nightOk: Boolean(c?.nightOk) };
  }

  /** What a person sees now: published, in their audience, not dismissed; ads only with consent. */
  feed(user: AuthUser, now = new Date()) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const [rows, members, consent, receipts] = await Promise.all([
        tx.announcement.findMany({
          where: {
            status: 'published',
            startsAt: { lte: now },
            OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          },
          orderBy: { startsAt: 'desc' },
          take: 50,
        }),
        this.membersOf(tx, user.userId),
        this.consented(tx, user.userId, 'in_app'),
        tx.announcementReceipt.findMany({ where: { userId: user.userId } }),
      ]);
      const dismissed = new Set(receipts.filter((r) => r.dismissedAt).map((r) => r.announcementId));
      const items = rows
        .filter((a) => !dismissed.has(a.id))
        .filter((a) => a.kind === 'notice' || consent.ok)
        .filter((a) => {
          const aud = a.audience as Audience;
          const open =
            !aud.orgTypes?.length &&
            !aud.roles?.length &&
            !aud.ownersOnly &&
            !aud.organizationIds?.length;
          return open || members.some((m) => inAudience(aud, m));
        })
        .map((a) => {
          const p = this.present(a);
          return {
            id: p.id,
            kind: p.kind,
            label: p.label,
            title: p.title,
            body: p.body,
            linkUrl: p.linkUrl,
            startsAt: p.startsAt,
          };
        });
      return { items, nextCursor: null };
    });
  }

  receipt(user: AuthUser, id: string, event: 'seen' | 'clicked' | 'dismissed') {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const a = await tx.announcement.findUnique({ where: { id }, select: { id: true } });
      if (!a) throw Errors.notFound('Announcement');
      const now = new Date();
      const field = event === 'seen' ? 'seenAt' : event === 'clicked' ? 'clickedAt' : 'dismissedAt';
      await tx.announcementReceipt.upsert({
        where: { announcementId_userId: { announcementId: id, userId: user.userId } },
        create: {
          announcementId: id,
          userId: user.userId,
          [field]: now,
          ...(event !== 'seen' ? { seenAt: now } : {}),
        },
        update: { [field]: now },
      });
    });
  }

  consents(user: AuthUser) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const rows = await tx.marketingConsent.findMany({ where: { userId: user.userId } });
      return {
        items: CHANNELS.map((channel) => {
          const r = rows.find((x) => x.channel === channel);
          return {
            channel,
            consented: Boolean(r?.consentedAt && !r.withdrawnAt),
            nightOk: Boolean(r?.nightOk),
            updatedAt: r?.updatedAt ?? null,
          };
        }),
      };
    });
  }

  setConsent(user: AuthUser, input: ConsentInput) {
    return this.db
      .run({ organizationId: null, userId: user.userId }, async (tx) => {
        const now = new Date();
        await tx.marketingConsent.upsert({
          where: { userId_channel: { userId: user.userId, channel: input.channel } },
          create: {
            userId: user.userId,
            channel: input.channel,
            consentedAt: input.consented ? now : null,
            withdrawnAt: input.consented ? null : now,
            nightOk: input.consented ? (input.nightOk ?? false) : false,
          },
          update: input.consented
            ? { consentedAt: now, withdrawnAt: null, nightOk: input.nightOk ?? false }
            : { withdrawnAt: now, nightOk: false },
        });
      })
      .then(() => this.consents(user));
  }

  // ---------------------------------------------------------------- job

  /**
   * Sends published announcements with push or Telegram once they start: one notification per
   * person in the audience (deduplicated), through the usual push and Telegram senders. Ads skip
   * people without consent on that channel, and wait for daytime unless they allowed night.
   */
  async sendDue(now = new Date()): Promise<number> {
    const due = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, async (tx) =>
      tx.announcement.findMany({
        where: {
          status: 'published',
          sentAt: null,
          startsAt: { lte: now },
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
      }),
    );
    let sent = 0;
    for (const a of due) {
      const pushy = a.channels.some((c) => c === 'push' || c === 'telegram');
      if (!pushy) {
        await this.markSent(a.id, now, 0);
        continue;
      }
      const night = isNight(now);
      if (a.kind === 'ad' && night) {
        // Daytime people wait; only people who allowed night ads could get it now, and they will
        // get it in the morning run with everyone else, which keeps one send per announcement.
        continue;
      }
      const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
        tx.organization.findMany({ select: { id: true, type: true } }),
      );
      const aud = a.audience as Audience;
      const reached = new Set<string>();
      const before = sent;
      for (const o of orgs) {
        if (aud.orgTypes?.length && !aud.orgTypes.includes(o.type)) continue;
        if (aud.organizationIds?.length && !aud.organizationIds.includes(o.id)) continue;
        sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
          await switchOrganization(tx, o.id);
          const members = await tx.membership.findMany({
            where: { organizationId: o.id, status: 'active' },
            select: { userId: true, role: true, owner: true },
          });
          const userIds: string[] = [];
          for (const m of members) {
            if (reached.has(m.userId)) continue;
            if (!inAudience(aud, { ...m, organizationId: o.id, orgType: o.type })) continue;
            if (a.kind === 'ad') {
              await tx.$queryRaw`SELECT set_config('app.system_job', 'on', true)`;
              const ok = await this.anyConsent(tx, m.userId, a.channels);
              if (!ok) continue;
            }
            reached.add(m.userId);
            userIds.push(m.userId);
          }
          await this.notifications.notify(tx, {
            organizationId: o.id,
            userIds,
            type: 'announcement',
            payload: {
              announcementId: a.id,
              kind: a.kind,
              title: a.kind === 'ad' ? `(광고) ${a.title}` : a.title,
              body: a.body,
            },
            dedupeKey: `announcement:${a.id}`,
          });
          return userIds.length;
        });
      }
      await this.markSent(a.id, now, sent - before);
    }
    return sent;
  }

  /** Ad consent on any of the channels, read in the job's system context. */
  private async anyConsent(tx: Tx, userId: string, channels: string[]): Promise<boolean> {
    const rows = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM marketing_consents
      WHERE user_id = ${userId}::uuid AND channel = ANY(${channels.filter((c) => c !== 'in_app')})
        AND consented_at IS NOT NULL AND withdrawn_at IS NULL`;
    return Number(rows[0]?.n ?? 0) > 0;
  }

  private markSent(id: string, now: Date, count: number) {
    return this.db.run({ organizationId: null, userId: SYSTEM_USER }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.system_job', 'on', true)`;
      await tx.announcement.updateMany({
        where: { id, sentAt: null },
        data: { sentAt: now, sentCount: count },
      });
    });
  }
}
