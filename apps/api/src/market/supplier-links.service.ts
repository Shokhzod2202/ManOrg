import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { TYPE_LABEL } from '../common/org-types';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import { copyCategories } from './custom-supplier-categories.service';
import { barcodeForms } from './gtin';
import { orderUnit } from './sell-unit';
import { type DisconnectSupplierInput, type ToManualInput } from './supplier-links.schemas';
import { regularPriceForTier, tierForBuyer } from './tier-pricing';

/**
 * Decided 2026-12-22 (owner): "Disconnecting Suppliers, so that they don't show in Suppliers tab,
 * but still be accessible for old records in Find Suppliers page."
 *
 * - A store admin disconnects an approved (or still pending) supplier. The link gets status
 *   'disconnected': every place that needs an approved link (catalog, ordering, reminders, order
 *   prompts, chat) stops for it, so nothing new happens by mistake.
 * - Old records stay: orders, deliveries and invoices belong to the pair, not the link, and the
 *   money screens accept a disconnected link, so both sides still see and settle what is owed.
 * - Refused while an order for today or later is still open: cancel it, or let it be delivered.
 * - Connecting again is the usual "Ask to buy from them"; the supplier approves it as before.
 * - Audited; the supplier's admins are told.
 */
@Injectable()
export class SupplierLinksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  disconnect(user: AuthUser, org: OrgContext, supplierId: string, input: DisconnectSupplierInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.openLink(tx, org, supplierId);
      const now = await this.close(tx, user, org, supplierId, link, input.reason ?? null);
      return { linkId: link.id, status: 'disconnected' as const, disconnectedAt: now };
    });
  }

  /**
   * Decided 2026-12-22 (owner): "Turning Connected Suppliers to manual suppliers so that I can
   * manage my suppliers if they stop supporting our system."
   *
   * In one step: a Manual supplier is made with the supplier's name and phone, and its list holds
   * every supplier item the store already matched to one of its own items (remembered by hand, or
   * the same barcode). Each line keeps how the supplier sells it (by the box of N, or by the
   * piece) and the store's regular price there now; a sale price is not copied. Then the supplier
   * is disconnected, as with Disconnect: refused while an order is open, old records stay, the
   * supplier is told. The store edits the Manual supplier like any other. Audited.
   */
  toManual(user: AuthUser, org: OrgContext, supplierId: string, input: ToManualInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.openLink(tx, org, supplierId);
      const storeId = org.organizationId;
      const supplier = await tx.organization.findUniqueOrThrow({
        where: { id: supplierId },
        select: { name: true, phone: true },
      });
      const mine = await tx.product.findMany({
        where: { organizationId: storeId, deletedAt: null },
        select: { id: true, barcodes: { select: { barcode: true } } },
      });
      const maps = await tx.supplierProductMap.findMany({
        where: { organizationId: storeId, supplierOrgId: supplierId },
        select: { supplierProductId: true, productId: true },
      });
      const live = new Set(mine.map((p) => p.id));
      const byCode = new Map<string, string>();
      for (const p of mine)
        for (const b of p.barcodes)
          for (const f of barcodeForms(b.barcode)) if (!byCode.has(f)) byCode.set(f, p.id);
      const remembered = new Map(
        maps.filter((m) => live.has(m.productId)).map((m) => [m.supplierProductId, m.productId]),
      );
      // The supplier's items and prices are read inside the supplier's organization (RLS).
      const now = new Date();
      const lines: {
        productId: string;
        supplierName: string;
        unit: string;
        unitsPerBox: number;
        price: number | null;
        piecePrice: number | null;
        alsoByPiece: boolean;
        category: string | null;
      }[] = [];
      await switchOrganization(tx, supplierId);
      try {
        const theirs = await tx.product.findMany({
          where: { organizationId: supplierId, deletedAt: null },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            caseQuantity: true,
            sellUnit: true,
            type: { select: { name: true } },
            barcodes: { select: { barcode: true } },
            prices: {
              orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
              take: 1,
              select: { unitPrice: true },
            },
          },
        });
        const tier =
          link.status === 'approved' ? await tierForBuyer(tx, supplierId, storeId) : null;
        const taken = new Set<string>();
        for (const p of theirs) {
          const productId =
            remembered.get(p.id) ??
            p.barcodes
              .flatMap((b) => barcodeForms(b.barcode))
              .map((f) => byCode.get(f))
              .find(Boolean);
          if (!productId || taken.has(productId)) continue;
          taken.add(productId);
          const each = await regularPriceForTier(
            tx,
            tier,
            p.id,
            p.prices[0]?.unitPrice ?? null,
            now,
          );
          const sold = orderUnit(p.caseQuantity, p.sellUnit);
          const byBox = sold !== 'item';
          const unitsPerBox = byBox ? p.caseQuantity! : 1;
          lines.push({
            productId,
            // Decided 2026-12-29 (issue 164): orders keep the name this supplier knows.
            supplierName: p.name,
            unit: byBox ? 'box' : 'piece',
            unitsPerBox,
            price: each === null ? null : each * unitsPerBox,
            piecePrice: byBox ? each : null,
            alsoByPiece: sold === 'both',
            category: p.type?.name ?? null,
          });
        }
      } finally {
        await switchOrganization(tx, storeId);
      }
      const name = (input.name ?? supplier.name).trim().slice(0, 120);
      const same = await tx.customSupplier.findFirst({
        where: {
          organizationId: storeId,
          archivedAt: null,
          name: { equals: name, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (same)
        throw Errors.conflict(
          'NAME_TAKEN',
          'You already have a Manual supplier with this name. Pick another name.',
        );
      const created = await tx.customSupplier.create({
        data: {
          organizationId: storeId,
          name,
          phone: supplier.phone,
          sourceOrgId: supplierId,
          // Decided 2026-12-26: its logo comes along and can be changed. A stored logo never changes.
          logoKey: link.bakery.logoKey,
          createdById: user.userId,
        },
      });
      // Decided 2026-12-29 (issue 166): its own categories come along.
      const categoryIds = await copyCategories(
        tx,
        org,
        created.id,
        lines.map((l) => l.category),
      );
      await tx.customSupplierItem.createMany({
        data: lines.map(({ category, ...l }, i) => ({
          ...l,
          categoryId: category === null ? null : (categoryIds.get(category) ?? null),
          organizationId: storeId,
          supplierId: created.id,
          sortOrder: i,
        })),
      });
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: actorFor(user),
        action: 'custom_supplier.from_supplier',
        entity: 'custom_supplier',
        entityId: created.id,
        after: { name, sourceOrgId: supplierId, items: lines.length },
      });
      await this.close(tx, user, org, supplierId, link, 'Turned into a Manual supplier');
      return { customSupplierId: created.id, name, items: lines.length };
    });
  }

  private async openLink(tx: Tx, org: OrgContext, supplierId: string) {
    if (org.organizationType !== 'contractor') throw Errors.forbidden();
    const link = await tx.contractorLink.findFirst({
      where: {
        organizationId: supplierId,
        contractorOrgId: org.organizationId,
        status: { in: ['pending', 'approved'] },
      },
      include: { bakery: { select: { name: true, timezone: true, logoKey: true } } },
    });
    if (!link) throw Errors.notFound('Supplier');
    return link;
  }

  /** Disconnects the link: refused while an order is open; audited; the supplier is told. */
  private async close(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    supplierId: string,
    link: Awaited<ReturnType<SupplierLinksService['openLink']>>,
    reason: string | null,
  ): Promise<Date> {
    const today = localDate(link.bakery.timezone);
    // Open: placed for today or later, and not delivered yet (no completed delivery that day).
    const from = new Date(`${today}T00:00:00Z`);
    const pair = { organizationId: supplierId, contractorOrgId: org.organizationId };
    // One query at a time: this runs inside an interactive transaction.
    const placed = await tx.order.findMany({
      where: { ...pair, status: 'placed', deliveryDate: { gte: from } },
      select: { deliveryDate: true },
    });
    const delivered = await tx.delivery.findMany({
      where: { ...pair, deliveryDate: { gte: from }, status: { not: 'draft' } },
      select: { deliveryDate: true },
    });
    const done = new Set(delivered.map((d) => d.deliveryDate.getTime()));
    const open = placed.filter((o) => !done.has(o.deliveryDate.getTime())).length;
    if (open)
      throw Errors.conflict(
        'OPEN_ORDERS',
        `${open} order(s) with this supplier are still open. Cancel them or wait for the delivery, then disconnect.`,
      );
    const now = new Date();
    const updated = await tx.contractorLink.updateMany({
      where: { id: link.id, version: link.version, status: link.status },
      data: {
        status: 'disconnected',
        disconnectedAt: now,
        disconnectedById: user.userId,
        version: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw Errors.versionConflict();
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'contractor_link.disconnect',
      entity: 'contractor_link',
      entityId: link.id,
      before: { status: link.status },
      after: { status: 'disconnected', reason },
    });
    const store = await tx.organization.findUnique({
      where: { id: org.organizationId },
      select: { name: true },
    });
    // The supplier's admins are read inside the supplier's organization (RLS).
    await switchOrganization(tx, supplierId);
    try {
      await this.notifications.notify(tx, {
        organizationId: supplierId,
        userIds: await this.notifications.admins(tx, supplierId),
        type: 'supplier.disconnected',
        payload: { storeId: org.organizationId, storeName: store?.name ?? '' },
      });
    } finally {
      await switchOrganization(tx, org.organizationId);
    }
    return now;
  }

  /** Suppliers this store disconnected (and is not connected to again), newest first. */
  disconnected(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const gone = await tx.contractorLink.findMany({
        where: { contractorOrgId: org.organizationId, status: 'disconnected' },
        orderBy: { disconnectedAt: 'desc' },
        include: {
          bakery: {
            select: { id: true, name: true, type: true, phone: true, address: true, logoKey: true },
          },
        },
      });
      const open = await tx.contractorLink.findMany({
        where: { contractorOrgId: org.organizationId, status: { in: ['pending', 'approved'] } },
        select: { organizationId: true },
      });
      const linked = new Set(open.map((l) => l.organizationId));
      const seen = new Set<string>();
      const items = [];
      for (const l of gone) {
        if (linked.has(l.organizationId) || seen.has(l.organizationId)) continue;
        seen.add(l.organizationId);
        const { logoKey, type, ...o } = l.bakery;
        items.push({
          linkId: l.id,
          organization: {
            ...o,
            type,
            typeLabel: TYPE_LABEL[type],
            logoUrl: logoKey ? await this.storage.signedUrl(logoKey) : null,
          },
          disconnectedAt: l.disconnectedAt,
        });
      }
      return { items };
    });
  }
}
