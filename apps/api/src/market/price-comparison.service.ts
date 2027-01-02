import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type CustomUnit, pricePerPiece } from './custom-item-units';
import { itemName } from './custom-suppliers.service';
import { itemCodes } from './item-link';
import { comparePrices, type PricedItem } from './price-comparison';
import { pricesForTier, tierForBuyer } from './tier-pricing';

/** Orders this old still say where the store buys an item. */
const LAST_ORDER_DAYS = 90;

export const comparisonQuery = z.strictObject({
  supplierId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(5000),
});
export type ComparisonQuery = z.infer<typeof comparisonQuery>;

/**
 * Decided 2027-01-01 (owner): a store sees what its own suppliers ask for the same product, side by
 * side. Only prices this store can already see: its approved suppliers' catalogs at its own price,
 * and its own Manual suppliers' lists. No supplier sees another's price, nor that it was compared.
 * Reading only.
 */
@Injectable()
export class PriceComparisonService {
  constructor(private readonly db: DatabaseService) {}

  compare(user: AuthUser, org: OrgContext, query: ComparisonQuery) {
    if (org.organizationType !== 'contractor') throw Errors.forbidden();
    const storeId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const products = await tx.product.findMany({
        where: { organizationId: storeId, deletedAt: null },
        select: {
          id: true,
          name: true,
          barcodes: { select: { barcode: true, unitsPerScan: true } },
        },
      });
      const since = new Date(Date.now() - LAST_ORDER_DAYS * 86_400_000);
      const items = [
        ...(await this.manualItems(tx, storeId, since)),
        ...(await this.connectedItems(tx, storeId, since)),
      ];
      const all = comparePrices(
        items,
        products.map((p) => ({ id: p.id, name: p.name, codes: p.barcodes })),
      ).filter(
        (c) => !query.supplierId || c.offers.some((o) => o.supplier.id === query.supplierId),
      );
      return {
        total: all.length,
        items: all.slice(0, query.limit).map((c) => ({
          ...c,
          offers: c.offers.map(({ codes: _codes, productId: _productId, ...o }) => o),
        })),
      };
    });
  }

  private async connectedItems(tx: Tx, storeId: string, since: Date): Promise<PricedItem[]> {
    const links = await tx.contractorLink.findMany({
      where: { contractorOrgId: storeId, status: 'approved' },
      orderBy: { createdAt: 'asc' },
      select: { bakery: { select: { id: true, name: true } } },
    });
    const maps = await tx.supplierProductMap.findMany({
      where: { organizationId: storeId },
      select: { supplierProductId: true, productId: true },
    });
    const matched = new Map(maps.map((m) => [m.supplierProductId, m.productId]));
    const orders = await tx.order.findMany({
      where: { contractorOrgId: storeId, status: 'placed', placedAt: { gte: since } },
      orderBy: { placedAt: 'asc' },
      select: { placedAt: true, lines: { select: { productId: true } } },
    });
    const last = new Map(
      orders.flatMap((o) => o.lines.map((l) => [l.productId, o.placedAt] as const)),
    );
    const now = new Date();
    const items: PricedItem[] = [];
    for (const { bakery: supplier } of links) {
      await switchOrganization(tx, supplier.id);
      const rows = await tx.product.findMany({
        where: { organizationId: supplier.id, deletedAt: null, hidden: false, available: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          caseQuantity: true,
          barcodes: { select: { barcode: true, unitsPerScan: true } },
          prices: {
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
            take: 1,
            select: { unitPrice: true },
          },
        },
      });
      const tier = await tierForBuyer(tx, supplier.id, storeId);
      const prices = await pricesForTier(
        tx,
        tier,
        rows.map((p) => ({ id: p.id, anchor: p.prices[0]?.unitPrice ?? null })),
        now,
      );
      for (const p of rows) {
        const price = prices.get(p.id) ?? null;
        if (price === null) continue;
        items.push({
          supplier: { id: supplier.id, name: supplier.name, manual: false },
          itemId: p.id,
          name: p.name,
          productId: matched.get(p.id) ?? null,
          codes: p.barcodes,
          unit: null,
          unitsPerBox: p.caseQuantity ?? 1,
          unitPrice: price,
          pricePerPiece: price,
          lastOrderedAt: last.get(p.id) ?? null,
        });
      }
    }
    await switchOrganization(tx, storeId);
    return items;
  }

  private async manualItems(tx: Tx, storeId: string, since: Date): Promise<PricedItem[]> {
    // Other stores' public Manual suppliers are readable, so every query names the store.
    const rows = await tx.customSupplierItem.findMany({
      where: {
        organizationId: storeId,
        archivedAt: null,
        price: { not: null },
        supplier: { organizationId: storeId, archivedAt: null, mergedIntoOrgId: null },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        productId: true,
        supplierName: true,
        barcodes: true,
        unit: true,
        unitsPerBox: true,
        price: true,
        piecePrice: true,
        alsoByPiece: true,
        product: { select: { name: true } },
        supplier: { select: { id: true, name: true } },
      },
    });
    if (!rows.length) return [];
    const lines = await tx.customSupplierOrderLine.findMany({
      where: {
        organizationId: storeId,
        order: { status: { not: 'cancelled' }, createdAt: { gte: since } },
      },
      orderBy: { order: { createdAt: 'asc' } },
      select: { itemId: true, order: { select: { createdAt: true } } },
    });
    const last = new Map(lines.map((l) => [l.itemId, l.order.createdAt]));
    return rows.map((r) => ({
      supplier: { id: r.supplier.id, name: r.supplier.name, manual: true },
      itemId: r.id,
      name: itemName(r),
      productId: r.productId,
      codes: itemCodes(r.barcodes),
      unit: r.unit as CustomUnit,
      unitsPerBox: r.unitsPerBox,
      unitPrice: r.price!,
      pricePerPiece: pricePerPiece(r)!,
      lastOrderedAt: last.get(r.id) ?? null,
    }));
  }
}
