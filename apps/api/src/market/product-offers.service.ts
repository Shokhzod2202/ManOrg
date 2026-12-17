import { Injectable } from '@nestjs/common';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization } from '../database/prisma-client';
import { StorageService } from '../storage/storage.service';
import { barcodeForms } from './gtin';
import type { SellUnit } from './sell-unit';
import { priceForTier, regularPriceForTier, saleAt, tierForBuyer } from './tier-pricing';

/** Seoul has no daylight saving. */
const SEOUL_OFFSET_MS = 9 * 3_600_000;
const seoulToday = () => new Date(Date.now() + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
const lastSaleDay = (endsAt: Date | null) =>
  endsAt ? new Date(endsAt.getTime() - 1 + SEOUL_OFFSET_MS).toISOString().slice(0, 10) : null;

/** A delivery in one of these states can no longer take a change to its order. */
const DONE_STATES = ['completed', 'confirmed', 'change_requested'] as const;

/**
 * Decided 2026-12-17 (owner): ordering from the Scan screen. For one of the store's items, every
 * approved supplier that sells the same product — linked by a shared barcode (in any of its GTIN
 * forms) or by a match the store chose by hand — with the store's own price, what is already on
 * the caller's truck for that supplier, and that supplier's placed orders that can still change.
 * Read only: adding goes through the truck and order change requests, which check and audit it.
 */
@Injectable()
export class ProductOffersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
  ) {}

  offers(user: AuthUser, org: OrgContext, productId: string) {
    const storeId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, organizationId: storeId, deletedAt: null },
        select: { id: true, name: true, barcodes: { select: { barcode: true } } },
      });
      if (!product) throw Errors.notFound('Product');
      const codes = [...new Set(product.barcodes.flatMap((b) => barcodeForms(b.barcode)))];
      const [links, maps, drafts, orders] = await Promise.all([
        tx.contractorLink.findMany({
          where: { contractorOrgId: storeId, status: 'approved' },
          orderBy: { createdAt: 'asc' },
          select: { bakery: { select: { id: true, name: true, logoKey: true } } },
        }),
        tx.supplierProductMap.findMany({
          where: { organizationId: storeId },
          select: { supplierOrgId: true, supplierProductId: true, productId: true },
        }),
        tx.orderDraft.findMany({
          where: { organizationId: storeId, userId: user.userId, closedAt: null },
          select: { supplierOrgId: true, lines: true, deliveryDate: true },
        }),
        tx.order.findMany({
          where: {
            contractorOrgId: storeId,
            status: 'placed',
            deliveryDate: { gte: new Date(`${seoulToday()}T00:00:00Z`) },
          },
          orderBy: [{ deliveryDate: 'asc' }, { placedAt: 'asc' }],
          select: {
            id: true,
            organizationId: true,
            deliveryDate: true,
            version: true,
            lines: { select: { productId: true, quantity: true } },
          },
        }),
      ]);
      // A supplier product the store matched by hand to another of its items is not this one.
      const mappedElsewhere = new Set(
        maps.filter((m) => m.productId !== productId).map((m) => m.supplierProductId),
      );
      const now = new Date();
      const items = [];
      for (const { bakery: supplier } of links) {
        const remembered = maps
          .filter((m) => m.productId === productId && m.supplierOrgId === supplier.id)
          .map((m) => m.supplierProductId);
        if (!codes.length && !remembered.length) continue;
        await switchOrganization(tx, supplier.id);
        const rows = await tx.product.findMany({
          where: {
            organizationId: supplier.id,
            deletedAt: null,
            hidden: false,
            OR: [
              ...(codes.length ? [{ barcodes: { some: { barcode: { in: codes } } } }] : []),
              ...(remembered.length ? [{ id: { in: remembered } }] : []),
            ],
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          select: {
            id: true,
            name: true,
            sellUnit: true,
            caseQuantity: true,
            available: true,
            imageUrl: true,
            prices: {
              orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
              take: 1,
              select: { unitPrice: true },
            },
          },
        });
        const matched = rows.filter((p) => remembered.includes(p.id) || !mappedElsewhere.has(p.id));
        if (!matched.length) continue;
        const tier = await tierForBuyer(tx, supplier.id, storeId);
        // Placed orders that can still take a change: no completed delivery for that day yet.
        const placed = [];
        for (const o of orders.filter((o) => o.organizationId === supplier.id)) {
          const done = await tx.delivery.findFirst({
            where: {
              organizationId: supplier.id,
              contractorOrgId: storeId,
              deliveryDate: o.deliveryDate,
              status: { in: [...DONE_STATES] },
            },
            select: { id: true },
          });
          if (!done) placed.push(o);
        }
        const draft = drafts.find((d) => d.supplierOrgId === supplier.id);
        const draftLines = (draft?.lines ?? []) as { productId: string; quantity: number }[];
        const logoUrl = supplier.logoKey ? await this.storage.signedUrl(supplier.logoKey) : null;
        for (const p of matched) {
          const anchor = p.prices[0]?.unitPrice ?? null;
          const sale = await saleAt(tx, p.id, now);
          items.push({
            supplier: { id: supplier.id, name: supplier.name, logoUrl },
            product: {
              id: p.id,
              name: p.name,
              sellUnit: p.sellUnit as SellUnit,
              caseQuantity: p.caseQuantity,
              available: p.available,
              imageUrl: p.imageUrl ? await this.storage.signedUrl(p.imageUrl) : null,
            },
            yourPrice: await priceForTier(tx, tier, p.id, anchor, now),
            regularPrice: await regularPriceForTier(tx, tier, p.id, anchor, now),
            sale: sale ? { salePrice: sale.price, until: lastSaleDay(sale.endsAt) } : null,
            onTruck: draftLines
              .filter((l) => l.productId === p.id)
              .reduce((n, l) => n + l.quantity, 0),
            openOrders: placed.map((o) => ({
              id: o.id,
              deliveryDate: o.deliveryDate.toISOString().slice(0, 10),
              version: o.version,
              quantity: o.lines
                .filter((l) => l.productId === p.id)
                .reduce((n, l) => n + l.quantity, 0),
              lines: o.lines,
            })),
          });
        }
      }
      await switchOrganization(tx, storeId);
      // Cheapest first, so the best price is on top when two suppliers sell it.
      items.sort((a, b) => (a.yourPrice ?? Infinity) - (b.yourPrice ?? Infinity));
      return { product: { id: product.id, name: product.name }, items };
    });
  }
}
