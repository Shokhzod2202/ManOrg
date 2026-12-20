import { Injectable } from '@nestjs/common';
import { actorFor, type AuditActor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { catalogTokenOrg, newCatalogToken } from '../market/catalog-links.service';
import { type SpeakerNotice, type SpeakerNoticesInput } from './speaker.schemas';

/** The link itself acts; recorded as the system with `via: 'speaker_link'`. */
const LINK: AuditActor = { type: 'user', id: '00000000-0000-4000-8000-000000000000' };
/** Payments older than this are never spoken, even on a page opened late. */
const WINDOW_MS = 15 * 60_000;
const LOCALES = ['en', 'ko', 'uz', 'ru'] as const;
type Locale = (typeof LOCALES)[number];

/** "Kim Minsu" → "Kim"; an empty name stays empty (the page then thanks without a name). */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

const localeOf = (l: string): Locale =>
  (LOCALES as readonly string[]).includes(l) ? (l as Locale) : 'en';

interface Row {
  token: string | null;
  notices: unknown;
  noticeMinutes: number;
  version: number;
  updatedAt: Date;
}

const noticesOf = (v: unknown): SpeakerNotice[] => (Array.isArray(v) ? (v as SpeakerNotice[]) : []);

/**
 * Decided 2026-12-18 (owner): the transfer speaker. An admin makes a secret link in Handheld
 * checkout → Set up. The page it opens needs no sign-in: it thanks each customer aloud, in the
 * customer's own app language, when their bank transfer is received, and reads the store's
 * notices in between. The token carries the store id, as catalog and order links do; the page
 * reads on behalf of the admin who made the link. A new link stops the old one.
 */
@Injectable()
export class SpeakerService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** The admin's view: the link path (null when off) and the notices. */
  get(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.view(await this.row(tx, org.organizationId)),
    );
  }

  /** Makes a new link; the old one, if any, stops working. */
  makeLink(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.row(tx, org.organizationId);
      const token = newCatalogToken(org.organizationId);
      const after = await tx.transferSpeaker.upsert({
        where: { organizationId: org.organizationId },
        create: { organizationId: org.organizationId, token, createdById: user.userId },
        update: { token, createdById: user.userId, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: before?.token ? 'transfer_speaker.link_replaced' : 'transfer_speaker.link_made',
        entity: 'transfer_speaker',
        entityId: after.id,
        before: { linkOn: Boolean(before?.token) },
        after: { linkOn: true },
      });
      return this.view(after);
    });
  }

  /** Turns the link off; the page stops speaking within a minute. */
  linkOff(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.row(tx, org.organizationId);
      if (!before?.token) return this.view(before);
      const after = await tx.transferSpeaker.update({
        where: { organizationId: org.organizationId },
        data: { token: null, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'transfer_speaker.link_off',
        entity: 'transfer_speaker',
        entityId: after.id,
        before: { linkOn: true },
        after: { linkOn: false },
      });
      return this.view(after);
    });
  }

  /** The admin saves the notices from the store app. */
  saveNotices(user: AuthUser, org: OrgContext, input: SpeakerNoticesInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.row(tx, org.organizationId);
      if (!before) {
        const after = await tx.transferSpeaker.create({
          data: {
            organizationId: org.organizationId,
            createdById: user.userId,
            notices: input.notices,
            noticeMinutes: input.noticeMinutes,
          },
        });
        await this.auditNotices(
          tx,
          org.organizationId,
          actorFor(user),
          after.id,
          null,
          input,
          'app',
        );
        return this.view(after);
      }
      return this.view(
        await this.writeNotices(tx, org.organizationId, actorFor(user), before, input, 'app'),
      );
    });
  }

  // ---- The page, by link ----------------------------------------------------------------------

  /** The store name, the notices and the server time (the page's clock for the next poll). */
  async page(token: string) {
    const found = await this.byToken(token);
    return this.db.run(found.ctx, async (tx) => {
      const store = await tx.organization.findUniqueOrThrow({
        where: { id: found.storeId },
        select: { name: true },
      });
      return { store: store.name, ...this.noticesView(found.row), now: new Date().toISOString() };
    });
  }

  /**
   * Bank transfers received after `after` (at most 15 minutes back): purchases whose transfer
   * part is paid and coupons bought by transfer. Each comes with the customer's first name, the
   * amount sent and the customer's app language, which the page speaks in.
   */
  async transfers(token: string, after: string | undefined) {
    const found = await this.byToken(token);
    const now = new Date();
    const floor = new Date(now.getTime() - WINDOW_MS);
    const since = after && new Date(after) > floor ? new Date(after) : floor;
    return this.db.run(found.ctx, async (tx) => {
      const [purchases, coupons] = await Promise.all([
        tx.clientPurchase.findMany({
          where: {
            organizationId: found.storeId,
            transferAmount: { gt: 0 },
            status: { in: ['paid', 'checked'] },
            paidAt: { gt: since },
          },
          select: { id: true, userId: true, transferAmount: true, paidAt: true },
          orderBy: { paidAt: 'asc' },
          take: 20,
        }),
        tx.couponOrder.findMany({
          where: { organizationId: found.storeId, status: 'approved', updatedAt: { gt: since } },
          select: { id: true, userId: true, price: true, reviewedAt: true, updatedAt: true },
          orderBy: { updatedAt: 'asc' },
          take: 20,
        }),
      ]);
      const users = await tx.user.findMany({
        where: { id: { in: [...new Set([...purchases, ...coupons].map((r) => r.userId))] } },
        select: { id: true, name: true, locale: true },
      });
      const byId = new Map(users.map((u) => [u.id, u]));
      const item = (id: string, userId: string, amount: number, at: Date) => ({
        id,
        firstName: firstName(byId.get(userId)?.name ?? ''),
        locale: localeOf(byId.get(userId)?.locale ?? 'en'),
        amount,
        at: at.toISOString(),
      });
      const items = [
        ...purchases.map((p) => item(p.id, p.userId, p.transferAmount, p.paidAt!)),
        // A coupon approved by the store keeps reviewedAt; one approved automatically has none.
        ...coupons
          .filter((c) => (c.reviewedAt ?? c.updatedAt) > since)
          .map((c) => item(c.id, c.userId, c.price, c.reviewedAt ?? c.updatedAt)),
      ].sort((a, b) => a.at.localeCompare(b.at));
      return { transfers: items, now: now.toISOString(), ...this.noticesView(found.row) };
    });
  }

  /** The notices saved from the page itself (anyone holding the link). */
  async saveNoticesByLink(token: string, input: SpeakerNoticesInput) {
    const found = await this.byToken(token);
    return this.db.run(found.ctx, async (tx) => {
      const after = await this.writeNotices(
        tx,
        found.storeId,
        LINK,
        found.row,
        input,
        'speaker_link',
      );
      return this.noticesView(after);
    });
  }

  // ---- helpers --------------------------------------------------------------------------------

  private async writeNotices(
    tx: Tx,
    storeId: string,
    actor: AuditActor,
    before: Row,
    input: SpeakerNoticesInput,
    via: 'app' | 'speaker_link',
  ) {
    const done = await tx.transferSpeaker.updateMany({
      where: { organizationId: storeId, version: input.version },
      data: {
        notices: input.notices,
        noticeMinutes: input.noticeMinutes,
        version: { increment: 1 },
      },
    });
    if (done.count !== 1) throw Errors.versionConflict();
    const after = (await this.row(tx, storeId))!;
    const row = await tx.transferSpeaker.findUniqueOrThrow({
      where: { organizationId: storeId },
      select: { id: true },
    });
    await this.auditNotices(tx, storeId, actor, row.id, before, input, via);
    return after;
  }

  private auditNotices(
    tx: Tx,
    storeId: string,
    actor: AuditActor,
    id: string,
    before: Row | null,
    input: SpeakerNoticesInput,
    via: 'app' | 'speaker_link',
  ) {
    return this.audit.record(tx, {
      organizationId: storeId,
      actor,
      action: 'transfer_speaker.notices',
      entity: 'transfer_speaker',
      entityId: id,
      before: before
        ? { via, notices: noticesOf(before.notices), noticeMinutes: before.noticeMinutes }
        : { via },
      after: { via, notices: input.notices, noticeMinutes: input.noticeMinutes },
    });
  }

  private row(tx: Tx, storeId: string): Promise<Row | null> {
    return tx.transferSpeaker.findUnique({
      where: { organizationId: storeId },
      select: { token: true, notices: true, noticeMinutes: true, version: true, updatedAt: true },
    });
  }

  private noticesView(r: Row | null) {
    return {
      notices: noticesOf(r?.notices),
      noticeMinutes: r?.noticeMinutes ?? 15,
      version: r?.version ?? 0,
    };
  }

  private view(r: Row | null) {
    return { path: r?.token ? `/speaker/${r.token}` : null, ...this.noticesView(r) };
  }

  /** The speaker a link points at; a wrong or turned-off link answers 404. */
  private async byToken(token: string) {
    const storeId = catalogTokenOrg(token);
    if (!storeId) throw Errors.notFound('Speaker');
    const row = await this.db.run({ organizationId: storeId, userId: null }, (tx) =>
      tx.transferSpeaker.findFirst({
        where: { organizationId: storeId, token },
        select: {
          token: true,
          notices: true,
          noticeMinutes: true,
          version: true,
          updatedAt: true,
          createdById: true,
        },
      }),
    );
    if (!row) throw Errors.notFound('Speaker');
    return { storeId, row, ctx: { organizationId: storeId, userId: row.createdById } };
  }
}
