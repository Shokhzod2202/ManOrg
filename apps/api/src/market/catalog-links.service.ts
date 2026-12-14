import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { assertReapplyAllowed } from '../common/memberships';
import { isSeller, TYPE_LABEL } from '../common/org-types';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import type {
  CatalogLinkSettings,
  CatalogOrderInput,
  PublicCatalogQuery,
} from './catalog-links.schemas';
import { catalogVersion, pickCatalogPhotos, topCategoryNames } from './catalog-card';
import { promotionsFor } from './promotions.service';
import { saleAt } from './tier-pricing';

const TOKEN = /^[A-Za-z0-9_-]{38}$/;
const DAY_MS = 86_400_000;
const SEOUL_OFFSET_MS = 9 * 3_600_000;
const lastSaleDay = (endsAt: Date | null) =>
  endsAt ? new Date(endsAt.getTime() - 1 + SEOUL_OFFSET_MS).toISOString().slice(0, 10) : null;

/**
 * Decided 2026-12-10 (owner, CAT-8): the token is the organization id (16 bytes) and 12 random
 * bytes, base64url. The browser sends only the token; the server reads the organization from it
 * and then looks the token up inside that organization, with row-level security on.
 */
export function newCatalogToken(organizationId: string): string {
  const id = Buffer.from(organizationId.replace(/-/g, ''), 'hex');
  return Buffer.concat([id, randomBytes(12)]).toString('base64url');
}

export function catalogTokenOrg(token: string): string | null {
  if (!TOKEN.test(token)) return null;
  const hex = Buffer.from(token, 'base64url').subarray(0, 16).toString('hex');
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type LinkRow = {
  id: string;
  token: string;
  showPrices: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
  version: number;
};

/**
 * Decided 2026-12-10 (owner, CAT-1 to CAT-10): a distributor shares its catalog as a public link.
 * Anyone with it sees the visible products (no stock, costs, other stores or tier names); a store
 * admin signs in to order. One link works at a time; a new link or turning it off stops the old
 * one. Changes are audited; views, link requests and orders are counted for the distributor.
 */
@Injectable()
export class CatalogLinksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  /** CAT-1, CAT-9: the link that works now (or null) and what links brought in 30 days. */
  current(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const row = await this.working(tx, org.organizationId);
      const since = new Date(Date.now() - 30 * DAY_MS);
      const counts = await tx.catalogLinkEvent.groupBy({
        by: ['kind'],
        where: { organizationId: org.organizationId, at: { gte: since } },
        _count: { _all: true },
      });
      const n = (k: string) => counts.find((c) => c.kind === k)?._count._all ?? 0;
      return {
        link: row ? present(row) : null,
        last30Days: { views: n('view'), requests: n('request'), orders: n('order') },
      };
    });
  }

  /** CAT-1: makes a new link (keeping the price switch); the one before stops working. */
  create(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const old = await this.working(tx, org.organizationId);
      if (old) await this.stop(tx, user, old.id);
      const row = await tx.catalogLink.create({
        data: {
          organizationId: org.organizationId,
          token: newCatalogToken(org.organizationId),
          showPrices: old?.showPrices ?? true,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'catalog_link.create',
        entity: 'catalog_link',
        entityId: row.id,
        before: old ? { replaced: old.id } : null,
        after: { id: row.id, showPrices: row.showPrices },
      });
      return { link: present(row) };
    });
  }

  /** CAT-10: keeps the working link, or makes one when there is none. */
  async on(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    const now = await this.db.run(dbContext(user, org), (tx) =>
      this.working(tx, org.organizationId),
    );
    return now ? { link: present(now) } : this.create(user, org);
  }

  /** CAT-3: shows or hides prices on the public page. */
  settings(user: AuthUser, org: OrgContext, input: CatalogLinkSettings) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const row = await this.working(tx, org.organizationId);
      if (!row) throw Errors.notFound('Link');
      const next = await tx.catalogLink.update({
        where: { id: row.id },
        data: { showPrices: input.showPrices, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'catalog_link.update',
        entity: 'catalog_link',
        entityId: row.id,
        before: { showPrices: row.showPrices },
        after: { showPrices: next.showPrices },
      });
      return { link: present(next) };
    });
  }

  /** CAT-1: turns the link off; stores already connected stay connected. */
  revoke(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const row = await this.working(tx, org.organizationId);
      if (!row) throw Errors.notFound('Link');
      await this.stop(tx, user, row.id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'catalog_link.revoke',
        entity: 'catalog_link',
        entityId: row.id,
        before: { revoked: false },
        after: { revoked: true },
      });
      return { link: null };
    });
  }

  /**
   * CAT-2, CAT-3, CAT-8: the public page. Visible products only, with the anchor price per item
   * and per box and a running sale, unless the distributor hides prices. A wrong, old or
   * turned-off link answers 404. A view is counted when the first page opens (no search, filter
   * or offset). Decided 2026-12-14: `limit` pages the list; without it every match is returned.
   * `thumbnailUrl` is the small copy, null when that copy does not exist yet.
   */
  async publicCatalog(token: string, query: PublicCatalogQuery) {
    const { link, sellerId } = await this.find(token);
    // Organizations are readable to signed-in people only, so the page is read on behalf of the
    // admin who made the link (as join and wall-screen links do).
    return this.db.run({ organizationId: sellerId, userId: link.createdById }, async (tx) => {
      const o = await tx.organization.findUnique({
        where: { id: sellerId },
        select: {
          id: true,
          name: true,
          type: true,
          address: true,
          phone: true,
          description: true,
          logoKey: true,
          directoryListed: true,
        },
      });
      if (!o || !isSeller(o.type)) throw Errors.notFound('Link');
      const visible = { organizationId: sellerId, deletedAt: null, hidden: false };
      const q = query.q;
      const where = {
        ...visible,
        ...(query.type ? { typeId: query.type } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' as const } },
                { productCode: { contains: q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };
      const include = {
        prices: {
          orderBy: [{ effectiveFrom: 'desc' as const }, { createdAt: 'desc' as const }],
          take: 1,
        },
        type: { select: { id: true, name: true } },
      };
      const paging = query.limit !== undefined;
      const offset = paging ? (query.offset ?? 0) : 0;
      const [total, rows] = await Promise.all([
        tx.product.count({ where }),
        tx.product.findMany({
          where,
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          include,
          ...(paging ? { take: query.limit, skip: offset } : {}),
        }),
      ]);
      const types = await tx.productType.findMany({
        where: { organizationId: sellerId, products: { some: visible } },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      });
      const now = new Date();
      const present = async (p: (typeof rows)[number]) => {
        const box = p.caseQuantity ?? null;
        const anchor = link.showPrices ? (p.prices[0]?.unitPrice ?? null) : null;
        const sale = link.showPrices ? await saleAt(tx, p.id, now) : null;
        const imageUrl = p.imageUrl ? await this.storage.signedUrl(p.imageUrl) : null;
        return {
          id: p.id,
          name: p.name,
          productCode: p.productCode,
          packQuantity: p.packQuantity === null ? null : Number(p.packQuantity),
          packUnit: p.packUnit,
          caseQuantity: box,
          sellUnit: p.sellUnit,
          halalStatus: p.halalStatus,
          available: p.available,
          type: p.type,
          imageUrl,
          thumbnailUrl: p.imageUrl ? await this.storage.productThumbUrl(p.imageUrl) : null,
          moreImageUrls: await Promise.all(p.moreImageKeys.map((k) => this.storage.signedUrl(k))),
          moreThumbnailUrls: await Promise.all(
            p.moreImageKeys.map((k) => this.storage.productThumbUrl(k)),
          ),
          price: anchor,
          boxPrice: anchor !== null && box ? anchor * box : null,
          sale: sale
            ? {
                salePrice: sale.price,
                boxSalePrice: box ? sale.price * box : null,
                until: lastSaleDay(sale.endsAt),
              }
            : null,
        };
      };
      const items = [];
      for (const p of rows) items.push(await present(p));
      // PRM-3: promotions for public visitors show at the top too. A later page is not another view.
      const counted = !q && !query.type && !query.preview && offset === 0;
      const promotions = await promotionsFor(
        tx,
        sellerId,
        { storeId: null, tierId: null, groupIds: [] },
        counted,
      );
      // The promoted products, so a page can still show them when they are not on it.
      const featured = [];
      if (paging) {
        const ids = [...new Set(promotions.flatMap((p) => p.productIds))];
        if (ids.length) {
          const extra = await tx.product.findMany({
            where: { ...visible, id: { in: ids } },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            include,
          });
          for (const p of extra) featured.push(await present(p));
        }
      }
      if (counted) {
        await tx.catalogLinkEvent.create({
          data: { organizationId: sellerId, linkId: link.id, kind: 'view' },
        });
        await tx.catalogLink.update({ where: { id: link.id }, data: { lastUsedAt: now } });
      }
      return {
        supplier: {
          id: o.id,
          name: o.name,
          typeLabel: TYPE_LABEL[o.type],
          description: o.description,
          address: o.address,
          phone: o.phone,
          logoUrl: o.logoKey ? await this.storage.signedUrl(o.logoKey) : null,
        },
        showPrices: link.showPrices,
        // CAT-7: search engines index the page only when the distributor is in the directory.
        index: o.directoryListed,
        categories: types,
        promotions,
        items,
        total,
        limit: paging ? (query.limit ?? null) : null,
        offset,
        featured,
      };
    });
  }

  /**
   * CAT-5, CAT-6: a store admin orders from the link (X-Organization-Id is the store). The basket
   * becomes the store's saved order for this distributor; nothing is ordered until the store
   * places it. A store already accepted opens New order with it (status approved). Otherwise a
   * request is sent (source catalog_link) and the saved order waits; it shows once the
   * distributor accepts, priced at the store's tier when it is placed.
   */
  async order(user: AuthUser, org: OrgContext, token: string, input: CatalogOrderInput) {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Only a store orders through this link.');
    }
    const { link, sellerId } = await this.find(token);
    if (sellerId === org.organizationId) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const seller = await tx.organization.findUnique({
        where: { id: sellerId },
        select: { id: true, name: true, type: true },
      });
      if (!seller || !isSeller(seller.type)) throw Errors.notFound('Link');
      const supplier = { id: seller.id, name: seller.name };
      const storeId = org.organizationId;
      let status: 'pending' | 'approved';
      let requested: string | null = null;
      const existing = await tx.contractorLink.findFirst({
        where: {
          organizationId: sellerId,
          contractorOrgId: storeId,
          status: { in: ['pending', 'approved'] },
        },
      });
      if (existing) {
        status = existing.status as 'pending' | 'approved';
      } else {
        const lastRejected = await tx.contractorLink.findFirst({
          where: { organizationId: sellerId, contractorOrgId: storeId, status: 'rejected' },
          orderBy: { decidedAt: 'desc' },
          select: { decidedAt: true },
        });
        assertReapplyAllowed(lastRejected?.decidedAt);
        const row = await tx.contractorLink.create({
          data: {
            organizationId: sellerId,
            contractorOrgId: storeId,
            status: 'pending',
            requestedById: user.userId,
            source: 'catalog_link',
          },
        });
        await this.audit.record(tx, {
          organizationId: storeId,
          actor: actorFor(user),
          action: 'contractor_link.apply',
          entity: 'contractor_link',
          entityId: row.id,
          after: { ...row, catalogLinkId: link.id },
        });
        status = 'pending';
        requested = row.id;
      }

      // The products, read in the distributor's organization: visible ones only.
      await switchOrganization(tx, sellerId);
      const products = await tx.product.findMany({
        where: {
          organizationId: sellerId,
          deletedAt: null,
          hidden: false,
          id: { in: input.lines.map((l) => l.productId) },
        },
        select: { id: true, name: true },
      });
      const names = new Map(products.map((p) => [p.id, p.name]));
      const merged = new Map<string, number>();
      for (const l of input.lines)
        if (names.has(l.productId))
          merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.quantity);
      if (!merged.size)
        throw Errors.validation({ lines: ['These products are no longer in the catalog.'] });
      if (requested) {
        await tx.catalogLinkEvent.create({
          data: { organizationId: sellerId, linkId: link.id, kind: 'request', storeOrgId: storeId },
        });
        const store = await tx.organization.findUnique({
          where: { id: storeId },
          select: { name: true },
        });
        await this.notifications.notify(tx, {
          organizationId: sellerId,
          userIds: await this.notifications.admins(tx, sellerId),
          type: 'application.created',
          payload: { applicationId: requested, kind: 'contractor', name: store?.name ?? '' },
        });
      }
      await tx.catalogLink.update({ where: { id: link.id }, data: { lastUsedAt: new Date() } });

      // The saved order, in the store's own organization.
      await switchOrganization(tx, storeId);
      const lines = [...merged].map(([productId, quantity]) => ({
        productId,
        quantity,
        name: names.get(productId)!,
        unitPrice: null,
      }));
      const open = await tx.orderDraft.findFirst({
        where: {
          organizationId: storeId,
          userId: user.userId,
          supplierOrgId: sellerId,
          closedAt: null,
        },
      });
      const draft = open
        ? await tx.orderDraft.update({
            where: { id: open.id },
            data: { lines, source: 'catalog_link', version: { increment: 1 } },
          })
        : await tx.orderDraft.create({
            data: {
              organizationId: storeId,
              userId: user.userId,
              supplierOrgId: sellerId,
              lines,
              source: 'catalog_link',
            },
          });
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: actorFor(user),
        action: 'order_draft.save',
        entity: 'order_draft',
        entityId: draft.id,
        before: open ? { lines: open.lines } : null,
        after: { supplierOrgId: sellerId, lines, source: 'catalog_link' },
      });
      return {
        status,
        requested: requested !== null,
        supplier,
        draftId: draft.id,
        lines: lines.length,
      };
    });
  }

  /**
   * Decided 2026-12-14 (owner): name, product count, busiest categories and a few pictures for the
   * link card. Not counted as a view. No prices, stock, costs or other stores. A wrong or
   * turned-off link is 404.
   */
  async card(token: string) {
    const { link, sellerId } = await this.find(token);
    return this.db.run({ organizationId: sellerId, userId: link.createdById }, async (tx) => {
      const visible = { organizationId: sellerId, deletedAt: null, hidden: false };
      const o = await tx.organization.findUnique({
        where: { id: sellerId },
        select: {
          name: true,
          type: true,
          logoKey: true,
          directoryListed: true,
          updatedAt: true,
        },
      });
      if (!o || !isSeller(o.type)) throw Errors.notFound('Link');
      const productCount = await tx.product.count({ where: visible });
      const maxProduct = await tx.product.aggregate({
        where: visible,
        _max: { updatedAt: true },
      });
      const grouped = await tx.product.groupBy({
        by: ['typeId'],
        where: { ...visible, typeId: { not: null } },
        _count: { _all: true },
      });
      const typeIds = grouped.flatMap((g) => (g.typeId ? [g.typeId] : []));
      const types = typeIds.length
        ? await tx.productType.findMany({
            where: { organizationId: sellerId, id: { in: typeIds } },
            select: { id: true, name: true },
          })
        : [];
      const countOf = new Map(grouped.map((g) => [g.typeId, g._count._all]));
      const categories = topCategoryNames(
        types.map((t) => ({ name: t.name, count: countOf.get(t.id) ?? 0 })),
      );
      const promotions = await promotionsFor(
        tx,
        sellerId,
        { storeId: null, tierId: null, groupIds: [] },
        false,
      );
      const promoIds = [...new Set(promotions.flatMap((p) => p.productIds))];
      const withPicture = { ...visible, NOT: { imageUrl: '' } };
      const promoPictured = promoIds.length
        ? await tx.product.findMany({
            where: { ...withPicture, id: { in: promoIds } },
            select: { id: true, imageUrl: true },
          })
        : [];
      const need = Math.max(0, 6 - pickCatalogPhotos(promoIds, promoPictured).length);
      const filler = need
        ? await tx.product.findMany({
            where: {
              ...withPicture,
              ...(promoIds.length ? { id: { notIn: promoIds } } : {}),
            },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            take: need,
            select: { id: true, imageUrl: true },
          })
        : [];
      const picked = pickCatalogPhotos(promoIds, [...promoPictured, ...filler]);
      const [logoUrl, photos] = await Promise.all([
        this.signQuiet(o.logoKey),
        Promise.all(picked.map((p) => this.signQuiet(p.imageUrl))),
      ]);
      return {
        name: o.name,
        productCount,
        categories,
        logoUrl,
        photos: photos.filter((u): u is string => !!u),
        version: catalogVersion([link.updatedAt, o.updatedAt, maxProduct._max.updatedAt]),
        index: o.directoryListed,
      };
    });
  }

  /** A picture link, or null when storage cannot sign it. The card still renders. */
  private async signQuiet(key: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      return await this.storage.signedUrl(key);
    } catch {
      return null;
    }
  }

  private working(tx: Tx, organizationId: string) {
    return tx.catalogLink.findFirst({
      where: { organizationId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  private stop(tx: Tx, user: AuthUser, id: string) {
    return tx.catalogLink.update({
      where: { id },
      data: { revokedAt: new Date(), revokedById: user.userId, version: { increment: 1 } },
    });
  }

  private assertSeller(org: OrgContext) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
  }

  /** The working link, read inside the organization its token names (RLS). */
  private async find(token: string) {
    const sellerId = catalogTokenOrg(token);
    if (!sellerId) throw Errors.notFound('Link');
    const link = await this.db.run({ organizationId: sellerId, userId: null }, (tx) =>
      tx.catalogLink.findFirst({ where: { organizationId: sellerId, token, revokedAt: null } }),
    );
    if (!link) throw Errors.notFound('Link');
    return { link, sellerId };
  }
}

function present(row: LinkRow) {
  return {
    id: row.id,
    token: row.token,
    // Relative to the store app; the page adds its own address.
    path: `/c/${row.token}`,
    showPrices: row.showPrices,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

/**
 * CAT-9: a saved order made from a catalog link was placed; the distributor's latest link counts
 * it. Called inside the store's transaction; leaves it in the store's organization.
 */
export async function countCatalogOrder(tx: Tx, storeId: string, sellerId: string) {
  await switchOrganization(tx, sellerId);
  const link = await tx.catalogLink.findFirst({
    where: { organizationId: sellerId },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  if (link)
    await tx.catalogLinkEvent.create({
      data: { organizationId: sellerId, linkId: link.id, kind: 'order', storeOrgId: storeId },
    });
  await switchOrganization(tx, storeId);
}
