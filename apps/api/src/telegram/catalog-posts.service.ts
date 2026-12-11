import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate, localTime, weekdayIn } from '../common/time';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { type Prisma } from '../generated/prisma/client';
import { type Tx } from '../database/prisma-client';
import { saleAt } from '../market/tier-pricing';
import { t } from './group-text';
import { esc } from './telegram.text';
import { type PostPicture } from './telegram-groups.service';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
/** Telegram allows ten pictures per album; a catalog post sends at most this many. */
const MAX_PICTURES = 30;
const won = (v: number) => `₩${v.toLocaleString('en-US')}`;

export interface ScheduleInput {
  version: number;
  enabled: boolean;
  linkIds: string[];
  weekdays: number[];
  time: string;
}

/**
 * Decided 2026-12-10 (owner): a distributor posts its catalog to connected Telegram groups, topics
 * and channels on the days and at the time it chooses (its own time zone), or at once. A post is
 * pictures of the available products with name and price (sale price when on sale), in albums of
 * ten, then a text list of everything with the catalog link as a button. Hidden products never
 * appear; prices are the anchor price, as on the public catalog link. The store bot sends it.
 */
@Injectable()
export class CatalogPostsService {
  private readonly config = env();

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  get(user: AuthUser, org: OrgContext) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await tx.telegramCatalogSchedule.findUnique({
        where: { organizationId: org.organizationId },
      });
      return {
        version: s?.version ?? 0,
        enabled: s?.enabled ?? false,
        linkIds: s?.linkIds ?? [],
        weekdays: s?.weekdays ?? [],
        time: s?.time ?? '09:00',
        lastRunOn: s?.lastRunOn ? s.lastRunOn.toISOString().slice(0, 10) : null,
      };
    });
  }

  save(user: AuthUser, org: OrgContext, input: ScheduleInput) {
    this.assertDistributor(org);
    return this.db
      .run(dbContext(user, org), async (tx) => {
        const linkIds = [...new Set(input.linkIds)];
        await this.checkLinks(tx, org.organizationId, linkIds);
        const weekdays = [...new Set(input.weekdays)].sort();
        if (input.enabled && (!linkIds.length || !weekdays.length))
          throw Errors.validation({
            schedule: ['Choose at least one chat and one day, or switch the schedule off.'],
          });
        const before = await tx.telegramCatalogSchedule.findUnique({
          where: { organizationId: org.organizationId },
        });
        if ((before?.version ?? 0) !== input.version) throw Errors.versionConflict();
        const data = { enabled: input.enabled, linkIds, weekdays, time: input.time };
        if (before) {
          const r = await tx.telegramCatalogSchedule.updateMany({
            where: { organizationId: org.organizationId, version: input.version },
            data: { ...data, version: { increment: 1 }, updatedById: user.userId },
          });
          if (r.count !== 1) throw Errors.versionConflict();
        } else {
          await tx.telegramCatalogSchedule.create({
            data: { organizationId: org.organizationId, ...data, updatedById: user.userId },
          });
        }
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'telegram_catalog.schedule',
          entity: 'organization',
          entityId: org.organizationId,
          before: before
            ? {
                enabled: before.enabled,
                linkIds: before.linkIds,
                weekdays: before.weekdays,
                time: before.time,
              }
            : null,
          after: data,
        });
      })
      .then(() => this.get(user, org));
  }

  /** Posts the catalog now to the chosen chats (default: the schedule's). */
  postNow(user: AuthUser, org: OrgContext, linkIds: string[] | null) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      let ids = linkIds;
      if (!ids) {
        const s = await tx.telegramCatalogSchedule.findUnique({
          where: { organizationId: org.organizationId },
        });
        ids = s?.linkIds ?? [];
      }
      ids = [...new Set(ids)];
      if (!ids.length) throw Errors.validation({ linkIds: ['Choose at least one chat.'] });
      await this.checkLinks(tx, org.organizationId, ids);
      const queued = await this.queue(tx, org.organizationId, ids);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'telegram_catalog.post',
        entity: 'organization',
        entityId: org.organizationId,
        after: { linkIds: ids, products: queued.products },
      });
      return queued;
    });
  }

  /** The job: every schedule due today at or after its time, once a day. */
  async runDue(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: 'distributor' },
        select: { id: true, timezone: true },
      }),
    );
    let posted = 0;
    for (const o of orgs) {
      const tz = o.timezone ?? 'Asia/Seoul';
      const today = localDate(tz, now);
      posted += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const s = await tx.telegramCatalogSchedule.findUnique({ where: { organizationId: o.id } });
        if (!s?.enabled || !s.linkIds.length) return 0;
        if (!s.weekdays.includes(weekdayIn(tz, now))) return 0;
        if (localTime(tz, now) < s.time) return 0;
        if (s.lastRunOn && s.lastRunOn.toISOString().slice(0, 10) === today) return 0;
        // Claimed first, so two API instances never post twice.
        const claimed = await tx.telegramCatalogSchedule.updateMany({
          where: { organizationId: o.id, version: s.version },
          data: { lastRunOn: new Date(`${today}T00:00:00Z`), version: { increment: 1 } },
        });
        if (claimed.count !== 1) return 0;
        const live = await tx.telegramChatLink.findMany({
          where: { id: { in: s.linkIds }, organizationId: o.id, disconnectedAt: null },
          select: { id: true },
        });
        if (!live.length) return 0;
        await this.queue(
          tx,
          o.id,
          live.map((l) => l.id),
        );
        return live.length;
      });
    }
    return posted;
  }

  /** One post per chat, in the chat's language; the telegram-send job sends them. */
  private async queue(tx: Tx, organizationId: string, linkIds: string[]) {
    const [org, links, products, catalogLink] = await Promise.all([
      tx.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
      tx.telegramChatLink.findMany({
        where: { id: { in: linkIds }, organizationId, disconnectedAt: null },
        select: { id: true, locale: true },
      }),
      tx.product.findMany({
        where: { organizationId, deletedAt: null, hidden: false, available: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          prices: {
            orderBy: [{ effectiveFrom: 'desc' as const }, { createdAt: 'desc' as const }],
            take: 1,
          },
        },
      }),
      tx.catalogLink.findFirst({
        where: { organizationId, revokedAt: null, showPrices: true },
        orderBy: { createdAt: 'desc' },
        select: { token: true },
      }),
    ]);
    const now = new Date();
    const items: {
      name: string;
      image: string | null;
      price: number | null;
      sale: number | null;
    }[] = [];
    for (const p of products) {
      const price = p.prices[0]?.unitPrice ?? null;
      const sale = await saleAt(tx, p.id, now);
      items.push({ name: p.name, image: p.imageUrl || null, price, sale: sale?.price ?? null });
    }
    const priceText = (i: (typeof items)[number]) =>
      i.sale !== null && i.price !== null
        ? `<s>${won(i.price)}</s> <b>${won(i.sale)}</b>`
        : i.price !== null
          ? `<b>${won(i.price)}</b>`
          : '';
    const media: PostPicture[] = items
      .filter((i) => i.image)
      .slice(0, MAX_PICTURES)
      .map((i) => ({ key: i.image!, caption: `${esc(i.name)}\n${priceText(i)}`.trim() }));
    const url = catalogLink ? `${this.config.STORE_APP_URL}/c/${catalogLink.token}` : null;
    for (const link of links) {
      const l = link.locale;
      const lines = [
        `🛒 <b>${esc(org?.name ?? '')}</b> · ${t('Catalog', l)}`,
        '',
        ...items.map((i) => `• ${esc(i.name)} ${priceText(i)}${i.sale !== null ? ' 🔥' : ''}`),
      ];
      if (!items.length) lines.push(t('No products to show right now.', l));
      // Telegram allows 4096 characters in one message.
      let text = lines.join('\n');
      if (text.length > 3900) text = `${text.slice(0, 3900)}\n…`;
      await tx.telegramChatPost.create({
        data: {
          organizationId,
          linkId: link.id,
          event: 'catalog',
          text,
          media: media as unknown as Prisma.InputJsonArray,
          url,
        },
      });
    }
    return { chats: links.length, products: items.length, pictures: media.length };
  }

  private async checkLinks(tx: Tx, organizationId: string, ids: string[]) {
    if (!ids.length) return;
    const found = await tx.telegramChatLink.count({
      where: { id: { in: ids }, organizationId, disconnectedAt: null },
    });
    if (found !== ids.length) throw Errors.notFound('Telegram group');
  }

  private assertDistributor(org: OrgContext) {
    if (org.organizationType !== 'distributor') throw Errors.forbidden();
  }
}
