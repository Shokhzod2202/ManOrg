import { Injectable } from '@nestjs/common';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import type { Prisma } from '../generated/prisma/client';
import { type CustomUnit, pricePerPiece } from './custom-item-units';
import { StorageService } from '../storage/storage.service';
import { barcodeForms } from './gtin';
import type { SellUnit } from './sell-unit';
import { priceForTier, regularPriceForTier, saleAt, tierForBuyer } from './tier-pricing';

/** Seoul has no daylight saving. */
const SEOUL_OFFSET_MS = 9 * 3_600_000;
const seoulToday = () => new Date(Date.now() + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
const lastSaleDay = (endsAt: Date | null) =>
  endsAt ? new Date(endsAt.getTime() - 1 + SEOUL_OFFSET_MS).toISOString().slice(0, 10) : null;

/** On the list of a Manual supplier the store orders from. */
const ORDERABLE = (storeId: string) => ({
  archivedAt: null,
  supplier: { organizationId: storeId, archivedAt: null, mergedIntoOrgId: null },
});

/** A delivery in one of these states can no longer take a change to its order. */
const DONE_STATES = ['completed', 'confirmed', 'change_requested'] as const;

/**
 * Decided 2026-12-17 (owner): ordering from the Scan screen. For one of the store's items, every
 * approved supplier that sells the same product — linked by a shared barcode (in any of its GTIN
 * forms) or by a match the store chose by hand — with the store's own price, what is already on
 * the caller's truck for that supplier, and that supplier's placed orders that can still change.
 * Read only: adding goes through the truck and order change requests, which check and audit it.
 *
 * Decided 2026-12-27 (owner): the store's Manual suppliers are listed too (`manual`), when the
 * item is on their list. The list holds the store's own items, so no barcode is compared.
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
      const manual = await this.manualOffers(tx, storeId, { productId }, drafts);
      return { product: { id: product.id, name: product.name }, items, manual };
    });
  }

  /**
   * Decided 2026-12-30 (owner, issue 209): a scanned barcode the store has no product for, but a
   * Manual supplier's list does. It is ordered the same way; no product is made. The name is the
   * supplier's own. 404 when no supplier's item without a product carries it.
   */
  offersByCode(user: AuthUser, org: OrgContext, code: string) {
    const storeId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const forms = [...new Set([code.trim(), ...barcodeForms(code.trim())])];
      const where = {
        productId: null,
        OR: forms.map((barcode) => ({ barcodes: { array_contains: [{ barcode }] } })),
      };
      const named = await tx.customSupplierItem.findFirst({
        where: { organizationId: storeId, ...ORDERABLE(storeId), ...where },
        orderBy: { createdAt: 'asc' },
        select: { supplierName: true },
      });
      if (!named) throw Errors.notFound('Barcode');
      const drafts = await tx.orderDraft.findMany({
        where: { organizationId: storeId, userId: user.userId, closedAt: null },
        select: { supplierOrgId: true, lines: true },
      });
      const manual = await this.manualOffers(tx, storeId, where, drafts);
      return { name: named.supplierName ?? code, manual };
    });
  }

  /**
   * The store's active Manual suppliers with this item on their list. Quantities are in what that
   * supplier sells by (boxes or pieces), as on their orders. Other stores' public Manual suppliers
   * are readable, so every query names the store.
   */
  private async manualOffers(
    tx: Tx,
    storeId: string,
    which: Prisma.CustomSupplierItemWhereInput,
    drafts: { supplierOrgId: string; lines: unknown }[],
  ) {
    const rows = await tx.customSupplierItem.findMany({
      where: {
        organizationId: storeId,
        ...ORDERABLE(storeId),
        ...which,
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        unit: true,
        unitsPerBox: true,
        price: true,
        piecePrice: true,
        alsoByPiece: true,
        supplier: { select: { id: true, name: true, logoKey: true } },
      },
    });
    if (!rows.length) return [];
    const orders = await tx.customSupplierOrder.findMany({
      where: {
        organizationId: storeId,
        supplierId: { in: rows.map((r) => r.supplier.id) },
        status: 'placed',
        pickupOn: { gte: new Date(`${seoulToday()}T00:00:00Z`) },
        // Adding sends the order's whole list again. With an item since taken off the supplier's
        // list that is refused, and a "none" from the supplier would be lost, so such an order is
        // changed on its own page instead.
        lines: {
          none: {
            OR: [
              { supplierQuantity: 0 },
              { item: { archivedAt: { not: null } } },
              // An item without a product stays orderable (issue 209).
              { item: { product: { is: { deletedAt: { not: null } } } } },
            ],
          },
        },
      },
      orderBy: [{ pickupOn: 'asc' }, { number: 'asc' }],
      select: {
        id: true,
        supplierId: true,
        number: true,
        pickupOn: true,
        version: true,
        lines: {
          orderBy: { sortOrder: 'asc' },
          select: { itemId: true, quantity: true, supplierQuantity: true, unit: true },
        },
      },
    });
    const offers = [];
    for (const r of rows) {
      const draft = drafts.find((d) => d.supplierOrgId === r.supplier.id);
      const draftLines = (draft?.lines ?? []) as {
        productId: string;
        quantity: number;
        unit?: CustomUnit;
      }[];
      const waiting = draftLines.find((l) => l.productId === r.id);
      const unit = r.unit as CustomUnit;
      offers.push({
        supplier: {
          id: r.supplier.id,
          name: r.supplier.name,
          logoUrl: r.supplier.logoKey ? await this.storage.signedUrl(r.supplier.logoKey) : null,
        },
        itemId: r.id,
        unit,
        unitsPerBox: r.unitsPerBox,
        price: r.price,
        pricePerPiece: pricePerPiece(r),
        alsoByPiece: r.alsoByPiece,
        onTruck: waiting?.quantity ?? 0,
        onTruckUnit: waiting?.unit ?? unit,
        openOrders: orders
          .filter((o) => o.supplierId === r.supplier.id)
          .map((o) => {
            // What the supplier said they have stands, so adding an item does not undo it.
            const lines = o.lines.map((l) => ({
              itemId: l.itemId,
              quantity: l.supplierQuantity ?? l.quantity,
              unit: l.unit as CustomUnit,
            }));
            const line = lines.find((l) => l.itemId === r.id);
            return {
              id: o.id,
              number: o.number,
              pickupOn: o.pickupOn.toISOString().slice(0, 10),
              version: o.version,
              quantity: line?.quantity ?? 0,
              unit: line?.unit ?? unit,
              lines,
            };
          }),
      });
    }
    // Priced per piece to compare a box with a piece; no price goes last.
    const perPiece = (o: { price: number | null; unitsPerBox: number }) =>
      o.price === null ? Infinity : o.price / o.unitsPerBox;
    return offers.sort((a, b) => {
      const [x, y] = [perPiece(a), perPiece(b)];
      return x === y ? 0 : x - y;
    });
  }
}
