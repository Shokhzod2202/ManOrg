import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { isSeller } from '../common/org-types';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import type {
  CreateGroupInput,
  CreatePromotionInput,
  GroupStoresInput,
  PromotionAddedInput,
  SetStoreGroupInput,
  UpdateGroupInput,
  UpdatePromotionInput,
} from './promotions.schemas';

const SEOUL_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;
/** The moment a Seoul day starts. */
const startOfDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - SEOUL_OFFSET_MS);
/** The moment after a Seoul day ends (the end day is included). */
const endOfDay = (day: string) => new Date(startOfDay(day).getTime() + DAY_MS);
const seoulDay = (at: Date) => new Date(at.getTime() + SEOUL_OFFSET_MS).toISOString().slice(0, 10);

type PromotionRow = {
  id: string;
  title: string;
  note: string | null;
  startsAt: Date;
  endsAt: Date;
  allStores: boolean;
  publicVisitors: boolean;
  groupIds: string[];
  tierIds: string[];
  status: string;
  version: number;
  createdAt: Date;
};

/** Who a promotion is for, as it is matched to one store. */
export interface Viewer {
  /** null for a public catalog visitor. */
  storeId: string | null;
  tierId: string | null;
  groupIds: string[];
}

/**
 * Decided 2026-12-10 (owner, PRM-1 to PRM-7): promotions for chosen kinds of stores. The
 * distributor names its own store groups (stores never see the names) and promotes products to
 * groups, price tiers, all its stores or public catalog visitors. A promotion is placement only:
 * the store pays its tier price or the running sale price, never a promotion price. Nothing is
 * deleted: groups are archived, members removed with a date, promotions paused or ended. Every
 * change is audited; what stores saw, added and ordered is counted for the distributor.
 */
@Injectable()
export class PromotionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // --- Store groups (PRM-1) -------------------------------------------------------------------

  listGroups(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), (tx) => this.groupsOf(tx, org.organizationId));
  }

  createGroup(user: AuthUser, org: OrgContext, input: CreateGroupInput) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const row = await this.makeGroup(tx, user, org, input.name);
      return { group: row };
    });
  }

  updateGroup(user: AuthUser, org: OrgContext, id: string, input: UpdateGroupInput) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.storeGroup.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Group');
      if (input.name !== undefined && input.name !== before.name)
        await this.assertFreeName(tx, org, input.name, id);
      const row = await tx.storeGroup.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.archived !== undefined
            ? { archivedAt: input.archived ? (before.archivedAt ?? new Date()) : null }
            : {}),
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'store_group.update',
        entity: 'store_group',
        entityId: id,
        before: { name: before.name, archived: before.archivedAt !== null },
        after: { name: row.name, archived: row.archivedAt !== null },
      });
      return { groups: (await this.groupsOf(tx, org.organizationId)).items };
    });
  }

  /** PRM-1: the stores in a group, several at once. Only this distributor's accepted stores. */
  setGroupStores(user: AuthUser, org: OrgContext, id: string, input: GroupStoresInput) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const group = await tx.storeGroup.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!group) throw Errors.notFound('Group');
      await this.putStores(tx, user, org, id, input.storeIds);
      return { groups: (await this.groupsOf(tx, org.organizationId)).items };
    });
  }

  /** PRM-7 (AI): a group by name, made when new, with exactly these stores. */
  setStoreGroup(user: AuthUser, org: OrgContext, input: SetStoreGroupInput) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const found = await tx.storeGroup.findFirst({
        where: {
          organizationId: org.organizationId,
          name: { equals: input.name, mode: 'insensitive' },
          archivedAt: null,
        },
      });
      const id = found?.id ?? (await this.makeGroup(tx, user, org, input.name)).id;
      await this.putStores(tx, user, org, id, input.storeIds);
      return { groups: (await this.groupsOf(tx, org.organizationId)).items };
    });
  }

  private async makeGroup(tx: Tx, user: AuthUser, org: OrgContext, name: string) {
    await this.assertFreeName(tx, org, name);
    const row = await tx.storeGroup.create({
      data: { organizationId: org.organizationId, name, createdById: user.userId },
    });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'store_group.create',
      entity: 'store_group',
      entityId: row.id,
      after: { name },
    });
    return {
      id: row.id,
      name: row.name,
      archived: false,
      storeIds: [] as string[],
      version: row.version,
    };
  }

  private async assertFreeName(tx: Tx, org: OrgContext, name: string, except?: string) {
    const clash = await tx.storeGroup.findFirst({
      where: {
        organizationId: org.organizationId,
        name: { equals: name, mode: 'insensitive' },
        archivedAt: null,
        ...(except ? { id: { not: except } } : {}),
      },
    });
    if (clash) throw Errors.conflict('GROUP_EXISTS', 'Another group has this name.');
  }

  private async putStores(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    groupId: string,
    storeIds: string[],
  ) {
    const want = new Set(storeIds);
    const linked = new Set(
      (
        await tx.contractorLink.findMany({
          where: {
            organizationId: org.organizationId,
            status: 'approved',
            contractorOrgId: { in: [...want] },
          },
          select: { contractorOrgId: true },
        })
      ).map((l) => l.contractorOrgId),
    );
    const unknown = [...want].filter((s) => !linked.has(s));
    if (unknown.length)
      throw Errors.validation({ storeIds: ['Only stores that buy from you can be in a group.'] });
    const now = await tx.storeGroupMember.findMany({
      where: { organizationId: org.organizationId, groupId, removedAt: null },
    });
    const have = new Set(now.map((m) => m.storeOrgId));
    const added = [...want].filter((s) => !have.has(s));
    const removed = now.filter((m) => !want.has(m.storeOrgId));
    if (added.length)
      await tx.storeGroupMember.createMany({
        data: added.map((storeOrgId) => ({
          organizationId: org.organizationId,
          groupId,
          storeOrgId,
          addedById: user.userId,
        })),
      });
    if (removed.length)
      await tx.storeGroupMember.updateMany({
        where: { id: { in: removed.map((m) => m.id) } },
        data: { removedAt: new Date(), removedById: user.userId },
      });
    if (added.length || removed.length)
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'store_group.stores',
        entity: 'store_group',
        entityId: groupId,
        before: { storeIds: [...have] },
        after: { storeIds: [...want], added, removed: removed.map((m) => m.storeOrgId) },
      });
  }

  private async groupsOf(tx: Tx, organizationId: string) {
    const groups = await tx.storeGroup.findMany({
      where: { organizationId },
      orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }],
    });
    const members = await tx.storeGroupMember.findMany({
      where: { organizationId, removedAt: null },
      select: { groupId: true, storeOrgId: true },
    });
    return {
      items: groups.map((g) => ({
        id: g.id,
        name: g.name,
        archived: g.archivedAt !== null,
        storeIds: members.filter((m) => m.groupId === g.id).map((m) => m.storeOrgId),
        version: g.version,
      })),
    };
  }

  // --- Promotions (PRM-2, PRM-6) --------------------------------------------------------------

  /** Promotions newest first, with their products and results; also the groups and tiers. */
  list(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.promotion.findMany({
        where: { organizationId: org.organizationId },
        orderBy: { createdAt: 'desc' },
        take: 200,
      });
      const items = [];
      for (const r of rows) items.push(await this.present(tx, r, true));
      const groups = (await this.groupsOf(tx, org.organizationId)).items;
      const tiers = await tx.priceTier.findMany({
        where: { organizationId: org.organizationId, deletedAt: null },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, name: true },
      });
      return { items, groups, tiers };
    });
  }

  create(user: AuthUser, org: OrgContext, input: CreatePromotionInput) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.checkRefs(tx, org, input.productIds, input.audience);
      const row = await tx.promotion.create({
        data: {
          organizationId: org.organizationId,
          title: input.title,
          note: input.note || null,
          startsAt: startOfDay(input.startsOn),
          endsAt: endOfDay(input.endsOn),
          allStores: input.audience.allStores,
          publicVisitors: input.audience.publicVisitors,
          groupIds: input.audience.groupIds,
          tierIds: input.audience.tierIds,
          createdById: user.userId,
        },
      });
      await this.putProducts(tx, org.organizationId, row.id, input.productIds);
      const view = await this.present(tx, row, false);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'promotion.create',
        entity: 'promotion',
        entityId: row.id,
        after: view,
      });
      return { promotion: view };
    });
  }

  update(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: UpdatePromotionInput,
  ) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.promotion.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Promotion');
      if (before.status === 'ended')
        throw Errors.conflict('PROMOTION_ENDED', 'This promotion has ended. Make a new one.');
      if (input.productIds || input.audience)
        await this.checkRefs(tx, org, input.productIds ?? [], input.audience);
      const startsAt = input.startsOn ? startOfDay(input.startsOn) : before.startsAt;
      const endsAt = input.endsOn ? endOfDay(input.endsOn) : before.endsAt;
      if (endsAt <= startsAt)
        throw Errors.validation({ endsOn: ['The end day is on or after the start day.'] });
      const beforeView = await this.present(tx, before, false);
      const result = await tx.promotion.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.note !== undefined ? { note: input.note || null } : {}),
          startsAt,
          endsAt,
          ...(input.audience
            ? {
                allStores: input.audience.allStores,
                publicVisitors: input.audience.publicVisitors,
                groupIds: input.audience.groupIds,
                tierIds: input.audience.tierIds,
              }
            : {}),
          ...(input.status ? { status: input.status } : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      if (input.productIds) await this.putProducts(tx, org.organizationId, id, input.productIds);
      const row = await tx.promotion.findUniqueOrThrow({ where: { id } });
      const view = await this.present(tx, row, false);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action:
          input.status && input.status !== before.status
            ? `promotion.${input.status === 'paused' ? 'pause' : 'resume'}`
            : 'promotion.update',
        entity: 'promotion',
        entityId: id,
        before: beforeView,
        after: view,
      });
      return { promotion: view };
    });
  }

  /** PRM-2: ends it now; it stays in the list with its results. */
  end(user: AuthUser, org: OrgContext, id: string) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.promotion.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Promotion');
      if (before.status === 'ended') return { promotion: await this.present(tx, before, true) };
      const now = new Date();
      const row = await tx.promotion.update({
        where: { id },
        data: {
          status: 'ended',
          endedAt: now,
          endsAt: before.endsAt < now ? before.endsAt : now,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'promotion.end',
        entity: 'promotion',
        entityId: id,
        before: { status: before.status, endsAt: before.endsAt.toISOString() },
        after: { status: 'ended', endsAt: row.endsAt.toISOString() },
      });
      return { promotion: await this.present(tx, row, true) };
    });
  }

  private async checkRefs(
    tx: Tx,
    org: OrgContext,
    productIds: string[],
    audience?: { groupIds: string[]; tierIds: string[] },
  ) {
    if (productIds.length) {
      const n = await tx.product.count({
        where: { organizationId: org.organizationId, deletedAt: null, id: { in: productIds } },
      });
      if (n !== productIds.length)
        throw Errors.validation({ productIds: ['Choose products from your own catalog.'] });
    }
    if (audience?.groupIds.length) {
      const n = await tx.storeGroup.count({
        where: {
          organizationId: org.organizationId,
          archivedAt: null,
          id: { in: audience.groupIds },
        },
      });
      if (n !== new Set(audience.groupIds).size)
        throw Errors.validation({ audience: ['Unknown or archived store group.'] });
    }
    if (audience?.tierIds.length) {
      const n = await tx.priceTier.count({
        where: {
          organizationId: org.organizationId,
          deletedAt: null,
          id: { in: audience.tierIds },
        },
      });
      if (n !== new Set(audience.tierIds).size)
        throw Errors.validation({ audience: ['Unknown or archived price tier.'] });
    }
  }

  /** The products in order; a product taken out is marked removed (kept for the results). */
  private async putProducts(
    tx: Tx,
    organizationId: string,
    promotionId: string,
    productIds: string[],
  ) {
    await tx.promotionProduct.updateMany({
      where: { organizationId, promotionId, removedAt: null },
      data: { removedAt: new Date() },
    });
    await tx.promotionProduct.createMany({
      data: productIds.map((productId, i) => ({
        organizationId,
        promotionId,
        productId,
        sortOrder: i,
      })),
    });
  }

  private async present(tx: Tx, r: PromotionRow, results: boolean) {
    const products = await tx.promotionProduct.findMany({
      where: { promotionId: r.id, removedAt: null },
      orderBy: { sortOrder: 'asc' },
      select: {
        product: {
          select: { id: true, name: true, hidden: true, available: true, deletedAt: true },
        },
      },
    });
    const now = new Date();
    const state =
      r.status === 'ended' || r.endsAt <= now
        ? 'ended'
        : r.status === 'paused'
          ? 'paused'
          : r.startsAt > now
            ? 'scheduled'
            : 'running';
    return {
      id: r.id,
      title: r.title,
      note: r.note,
      startsOn: seoulDay(r.startsAt),
      endsOn: seoulDay(new Date(r.endsAt.getTime() - 1)),
      audience: {
        allStores: r.allStores,
        publicVisitors: r.publicVisitors,
        groupIds: r.groupIds,
        tierIds: r.tierIds,
      },
      status: r.status,
      state,
      products: products.map((p) => ({
        id: p.product.id,
        name: p.product.name,
        shown: !p.product.hidden && p.product.available && !p.product.deletedAt,
      })),
      ...(results ? { results: await this.results(tx, r.id) } : {}),
      version: r.version,
      createdAt: r.createdAt.toISOString(),
    };
  }

  /** PRM-6: stores that saw it, items added from it and boxes (or items) ordered from it. */
  private async results(tx: Tx, promotionId: string) {
    const seen = await tx.promotionEvent.findMany({
      where: { promotionId, kind: 'seen', storeOrgId: { not: null } },
      distinct: ['storeOrgId'],
      select: { storeOrgId: true },
    });
    const sums = await tx.promotionEvent.groupBy({
      by: ['kind'],
      where: { promotionId, kind: { in: ['added', 'ordered'] } },
      _count: { _all: true },
      _sum: { quantity: true },
    });
    const of = (k: string) => sums.find((s) => s.kind === k);
    return {
      storesSaw: seen.length,
      publicViews: await tx.promotionEvent.count({
        where: { promotionId, kind: 'seen', storeOrgId: null },
      }),
      added: of('added')?._count._all ?? 0,
      ordered: of('ordered')?._sum.quantity ?? 0,
    };
  }

  /** PRM-6: a store added a promoted product from the Promoted row (the store is the caller). */
  added(
    user: AuthUser,
    org: OrgContext,
    sellerId: string,
    promotionId: string,
    input: PromotionAddedInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const linked = await tx.contractorLink.findFirst({
        where: {
          organizationId: sellerId,
          contractorOrgId: org.organizationId,
          status: 'approved',
        },
        select: { id: true },
      });
      if (!linked) throw Errors.notFound('Supplier');
      await switchOrganization(tx, sellerId);
      const viewer = await viewerAt(tx, sellerId, org.organizationId);
      const visible = await promotionsFor(tx, sellerId, viewer, false);
      const promo = visible.find((p) => p.id === promotionId);
      if (!promo) throw Errors.notFound('Promotion');
      if (!promo.productIds.includes(input.productId))
        throw Errors.validation({ productId: ['This product is not in the promotion.'] });
      await tx.promotionEvent.create({
        data: {
          organizationId: sellerId,
          promotionId,
          storeOrgId: org.organizationId,
          productId: input.productId,
          kind: 'added',
          quantity: input.quantity,
        },
      });
      return { ok: true };
    });
  }

  private assertSeller(org: OrgContext) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
  }
}

/**
 * The promotions this viewer sees from a seller, newest first, with the products still shown
 * (hidden or unavailable ones drop out by themselves; a promotion with none left is not shown).
 * Runs inside the seller's organization. Counts one "seen" per store per day.
 */
export async function promotionsFor(tx: Tx, sellerId: string, viewer: Viewer, count: boolean) {
  const now = new Date();
  const rows = await tx.promotion.findMany({
    where: {
      organizationId: sellerId,
      status: 'active',
      startsAt: { lte: now },
      endsAt: { gt: now },
      ...(viewer.storeId === null
        ? { publicVisitors: true }
        : {
            OR: [
              { allStores: true },
              ...(viewer.tierId ? [{ tierIds: { has: viewer.tierId } }] : []),
              ...(viewer.groupIds.length ? [{ groupIds: { hasSome: viewer.groupIds } }] : []),
            ],
          }),
    },
    orderBy: { createdAt: 'desc' },
    include: {
      products: {
        where: {
          removedAt: null,
          product: { hidden: false, available: true, deletedAt: null },
        },
        orderBy: { sortOrder: 'asc' },
        select: { productId: true },
      },
    },
  });
  const shown = rows.filter((r) => r.products.length);
  if (count && shown.length) {
    const since = startOfDay(seoulDay(now));
    for (const r of shown) {
      if (viewer.storeId) {
        const today = await tx.promotionEvent.findFirst({
          where: {
            promotionId: r.id,
            kind: 'seen',
            storeOrgId: viewer.storeId,
            at: { gte: since },
          },
          select: { id: true },
        });
        if (today) continue;
      }
      await tx.promotionEvent.create({
        data: {
          organizationId: sellerId,
          promotionId: r.id,
          storeOrgId: viewer.storeId,
          kind: 'seen',
        },
      });
    }
  }
  return shown.map((r) => ({
    id: r.id,
    title: r.title,
    note: r.note,
    productIds: r.products.map((p) => p.productId),
  }));
}

/** The store's tier and groups at this seller, read inside the seller's organization. */
export async function viewerAt(tx: Tx, sellerId: string, storeId: string): Promise<Viewer> {
  const link = await tx.contractorLink.findFirst({
    where: { organizationId: sellerId, contractorOrgId: storeId, status: 'approved' },
    select: { priceTierId: true },
  });
  const groups = await tx.storeGroupMember.findMany({
    where: {
      organizationId: sellerId,
      storeOrgId: storeId,
      removedAt: null,
      group: { archivedAt: null },
    },
    select: { groupId: true },
  });
  return { storeId, tierId: link?.priceTierId ?? null, groupIds: groups.map((g) => g.groupId) };
}

/**
 * PRM-6: an order was placed; each line in a promotion the store sees counts as ordered from
 * it (in boxes when the product has a box size). Runs inside the seller's organization.
 */
export async function countPromotedOrder(
  tx: Tx,
  sellerId: string,
  storeId: string,
  lines: { productId: string; quantity: number }[],
) {
  const viewer = await viewerAt(tx, sellerId, storeId);
  const promos = await promotionsFor(tx, sellerId, viewer, false);
  if (!promos.length) return;
  const boxes = new Map(
    (
      await tx.product.findMany({
        where: { organizationId: sellerId, id: { in: lines.map((l) => l.productId) } },
        select: { id: true, caseQuantity: true },
      })
    ).map((p) => [p.id, p.caseQuantity]),
  );
  for (const l of lines)
    for (const p of promos)
      if (p.productIds.includes(l.productId)) {
        const box = boxes.get(l.productId);
        await tx.promotionEvent.create({
          data: {
            organizationId: sellerId,
            promotionId: p.id,
            storeOrgId: storeId,
            productId: l.productId,
            kind: 'ordered',
            quantity: box ? Math.ceil(l.quantity / box) : l.quantity,
          },
        });
      }
}
