import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { assertReapplyAllowed } from '../common/memberships';
import { isSeller, TYPE_LABEL } from '../common/org-types';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Decided 2026-12-07 (owner): a distributor (or producer) shares a join link. A store that opens
 * it sees the seller and asks to buy in one tap, after signing up or in if it has to; the seller
 * then accepts it on Stores, as any request. One link works at a time: a new link or turning it
 * off stops the old one. Every change is audited.
 */
@Injectable()
export class JoinLinksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The link that works now, or null. */
  current(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const row = await tx.storeJoinLink.findFirst({
        where: { organizationId: org.organizationId, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      return { link: row ? present(org.organizationId, row) : null };
    });
  }

  /** Makes a new link; the one before (if any) stops working. */
  create(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const now = new Date();
      const old = await tx.storeJoinLink.findMany({
        where: { organizationId: org.organizationId, revokedAt: null },
        select: { id: true },
      });
      if (old.length) {
        await tx.storeJoinLink.updateMany({
          where: { id: { in: old.map((o) => o.id) }, revokedAt: null },
          data: { revokedAt: now, revokedById: user.userId, version: { increment: 1 } },
        });
      }
      const row = await tx.storeJoinLink.create({
        data: {
          organizationId: org.organizationId,
          token: randomBytes(18).toString('base64url'),
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'store_join_link.create',
        entity: 'store_join_link',
        entityId: row.id,
        before: old.length ? { replaced: old.map((o) => o.id) } : null,
        after: { id: row.id },
      });
      return { link: present(org.organizationId, row) };
    });
  }

  /** Turns the link off; stores already connected stay connected. */
  revoke(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.storeJoinLink.findMany({
        where: { organizationId: org.organizationId, revokedAt: null },
        select: { id: true },
      });
      if (!rows.length) throw Errors.notFound('Link');
      await tx.storeJoinLink.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: user.userId, version: { increment: 1 } },
      });
      for (const r of rows) {
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'store_join_link.revoke',
          entity: 'store_join_link',
          entityId: r.id,
          before: { revoked: false },
          after: { revoked: true },
        });
      }
    });
  }

  /** What a store sees before connecting. No account needed. A wrong or old link answers 404. */
  async preview(sellerId: string, token: string) {
    const link = await this.find(sellerId, token);
    // Organizations are readable to signed-in people only, so the seller is read on behalf of the
    // admin who made the link (as wall-screen links do).
    return this.db.run({ organizationId: sellerId, userId: link.createdById }, async (tx) => {
      const o = await tx.organization.findUnique({
        where: { id: sellerId },
        select: {
          id: true,
          name: true,
          type: true,
          address: true,
          phone: true,
          contactEmail: true,
          description: true,
        },
      });
      if (!o || !isSeller(o.type)) throw Errors.notFound('Link');
      const products = await tx.product.count({
        where: { organizationId: sellerId, deletedAt: null, hidden: false },
      });
      return { supplier: { ...o, typeLabel: TYPE_LABEL[o.type], products } };
    });
  }

  /**
   * The store (the caller's organization) asks to buy from the seller behind the link. Decided
   * 2026-12-07 (owner): the seller still accepts each store, with its price tier and delivery days
   * (the Stores page). Asking again while it waits, or once accepted, answers the same, so opening
   * the link twice is harmless. A store declined less than 7 days ago waits, as with any request.
   */
  async connect(user: AuthUser, org: OrgContext, sellerId: string, token: string) {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Only a store connects through this link.');
    }
    const link = await this.find(sellerId, token);
    if (sellerId === org.organizationId) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const seller = await tx.organization.findUnique({
        where: { id: sellerId },
        select: { id: true, name: true, type: true },
      });
      if (!seller || !isSeller(seller.type)) throw Errors.notFound('Link');
      const supplier = { id: seller.id, name: seller.name, typeLabel: TYPE_LABEL[seller.type] };
      const existing = await tx.contractorLink.findFirst({
        where: {
          organizationId: sellerId,
          contractorOrgId: org.organizationId,
          status: { in: ['pending', 'approved'] },
        },
      });
      if (existing) {
        return { id: existing.id, status: existing.status, alreadySent: true, supplier };
      }
      const lastRejected = await tx.contractorLink.findFirst({
        where: {
          organizationId: sellerId,
          contractorOrgId: org.organizationId,
          status: 'rejected',
        },
        orderBy: { decidedAt: 'desc' },
        select: { decidedAt: true },
      });
      assertReapplyAllowed(lastRejected?.decidedAt);
      const row = await tx.contractorLink.create({
        data: {
          organizationId: sellerId,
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
        entityId: row.id,
        after: { ...row, joinLinkId: link.id },
      });
      const store = await tx.organization.findUnique({
        where: { id: org.organizationId },
        select: { name: true },
      });
      // The seller hears it in its own organization, as with any store's request.
      await switchOrganization(tx, sellerId);
      await tx.storeJoinLink.update({ where: { id: link.id }, data: { lastUsedAt: new Date() } });
      await this.notifications.notify(tx, {
        organizationId: sellerId,
        userIds: await this.notifications.admins(tx, sellerId),
        type: 'application.created',
        payload: { applicationId: row.id, kind: 'contractor', name: store?.name ?? '' },
      });
      return { id: row.id, status: row.status, alreadySent: false, supplier };
    });
  }

  private assertSeller(org: OrgContext) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
  }

  /** The working link, read inside the seller's organization (RLS). */
  private async find(sellerId: string, token: string) {
    if (!UUID.test(sellerId) || !TOKEN.test(token)) throw Errors.notFound('Link');
    const link = await this.db.run({ organizationId: sellerId, userId: null }, (tx) =>
      tx.storeJoinLink.findFirst({
        where: { organizationId: sellerId, token, revokedAt: null },
      }),
    );
    if (!link) throw Errors.notFound('Link');
    return link;
  }
}

function present(
  sellerId: string,
  row: { id: string; token: string; createdAt: Date; lastUsedAt: Date | null },
) {
  return {
    id: row.id,
    // Relative to the store app; the page adds its own address.
    path: `/connect?to=${sellerId}&key=${row.token}`,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}
