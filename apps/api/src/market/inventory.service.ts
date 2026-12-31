import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { once } from '../common/once';
import { type AuthUser, dbContext, type OrgContext, orgCan } from '../common/request-context';
import { addDays, localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchUser, type Tx } from '../database/prisma-client';
import { type HalalStatus, type PackUnit, type Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  type AdjustInput,
  type CountInput,
  type CountsQuery,
  type ExpiringQuery,
  type LotExpiryInput,
  type MovementsQuery,
  type ReceiveDeliveryInput,
  type TakeOutDeliveryInput,
  type ReceiveInput,
  type StockOutInput,
  type StockQuery,
} from './inventory.schemas';
import { lastSaleDay } from './catalog.service';
import { freeSupplierOnlyBarcodes, linkItemsTo } from './item-link';
import { posStatus } from './pos-status';
import { sellAgain } from './selling';
import {
  addStock,
  defaultLocation,
  deliveryInStock,
  productsNeedingCount,
  resolveLocation,
  takeStock,
} from './stock-ledger';
import { AUTO_CORRECT, AUTO_RECEIVE, autoStockInOn, supplierMatches } from './auto-receive';
import { suggestMarkdown } from './markdown';
import { daysUntilExpiry, nearExpiryWindow } from './near-expiry';
import { salesPace } from './sales-pace';
import { parseSaleTime } from './sale-time';
import { matchesSearch } from './search-text';
import { barcodeForms } from './gtin';
import { parseScaleBarcode, scaleItemBarcodes } from './scale-barcode';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/**
 * Store platform M3 (docs/store/DESIGN.md section 6): stock on hand by lot and expiry,
 * receiving (by hand or from a supplier's delivery), sales and write-offs, counts, admin
 * corrections, the movement history, expiry alerts and their settings.
 */
/**
 * One line of a stock count: what was counted and what the app showed at that moment.
 * `expiresOn` is present only when the count gives an expiry date. Null is no expiry date.
 * `whole` (decided 2026-12-20, owner): the counted number is the product's whole amount at the
 * location, all with that expiry, and `system` is the whole amount the app showed. Lines saved
 * before that date have no `whole`: their `system` is the one lot, and they still set that lot.
 */
interface CountLine {
  productId: string;
  counted: number;
  system: number;
  expiresOn?: string | null;
  whole?: boolean;
}

/** The calendar day a named lot uses. Null is the lot with no expiry date. */
const lotDay = (expiresOn: string | null) =>
  expiresOn ? new Date(`${expiresOn}T00:00:00Z`) : null;

@Injectable()
export class InventoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async assertProducts(tx: Tx, org: OrgContext, ids: string[]) {
    const unique = [...new Set(ids)];
    const found = await tx.product.count({
      where: { organizationId: org.organizationId, id: { in: unique }, deletedAt: null },
    });
    if (found !== unique.length) throw Errors.validation({ lines: ['Unknown product.'] });
  }

  stock(user: AuthUser, org: OrgContext, q: StockQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const today = localDate(
        (await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } })).timezone,
      );
      const products = await tx.product.findMany({
        where: {
          organizationId: org.organizationId,
          deletedAt: null,
        },
        orderBy: [{ name: 'asc' }],
        select: {
          id: true,
          name: true,
          productCode: true,
          typeId: true,
          sellingStoppedAt: true,
          barcodes: { select: { barcode: true }, orderBy: { barcode: 'asc' } },
          stockLots: {
            where: {
              quantity: { not: 0 },
              ...(q.location_id ? { locationId: q.location_id } : {}),
            },
            orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }],
            select: {
              id: true,
              quantity: true,
              expiresOn: true,
              lotCode: true,
              location: { select: { id: true, name: true } },
            },
          },
        },
      });
      // Decided 2026-12-10: forgiving search (see search-text.ts), done here so the apostrophe
      // kind, spaces and word order do not matter. A scale label finds its item (2026-12-09).
      const needs = await productsNeedingCount(tx, org.organizationId);
      // A shop barcode in any written form (UPC-A with or without a 0 in front, UPC-E), 2026-12-17.
      const scale = q.q ? [...barcodeForms(q.q), ...scaleItemBarcodes(q.q)] : [];
      const found = q.q
        ? products.filter(
            (p) =>
              p.barcodes.some((b) => b.barcode === q.q || scale.includes(b.barcode)) ||
              matchesSearch(q.q, [p.name, p.productCode]),
          )
        : products;
      return {
        items: found.map((p) => {
          const onHand = p.stockLots.reduce((s, l) => s + l.quantity, 0);
          const dated = p.stockLots.filter((l) => l.expiresOn && l.quantity > 0);
          return {
            productId: p.id,
            name: p.name,
            productCode: p.productCode,
            // Decided 2026-12-09 (owner): Count searches, scans and filters by category on the phone.
            categoryId: p.typeId,
            barcodes: p.barcodes.map((b) => b.barcode),
            onHand,
            // Decided 2026-12-29 (owner): the stock lists leave out what the store stopped selling.
            sellingStopped: p.sellingStoppedAt !== null,
            needsCount: needs.has(p.id),
            nearestExpiry: iso(dated[0]?.expiresOn ?? null),
            expired: dated.some((l) => iso(l.expiresOn)! < today),
            lots: p.stockLots.map((l) => ({
              id: l.id,
              quantity: l.quantity,
              expiresOn: iso(l.expiresOn),
              lotCode: l.lotCode,
              location: l.location,
            })),
          };
        }),
        nextCursor: null,
      };
    });
  }

  // ---------------------------------------------------------------- locations

  locations(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await defaultLocation(tx, org.organizationId);
      const rows = await tx.stockLocation.findMany({
        where: { organizationId: org.organizationId },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });
      return {
        items: rows.map((l) => ({
          id: l.id,
          name: l.name,
          isDefault: l.isDefault,
          archived: l.archivedAt !== null,
          version: l.version,
        })),
        nextCursor: null,
      };
    });
  }

  createLocation(user: AuthUser, org: OrgContext, name: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await defaultLocation(tx, org.organizationId);
      const row = await tx.stockLocation.create({
        data: { organizationId: org.organizationId, name },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock_location.create',
        entity: 'stock_location',
        entityId: row.id,
        after: row,
      });
      return { id: row.id, name: row.name, isDefault: false, archived: false, version: 1 };
    });
  }

  updateLocation(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: { name?: string; archived?: boolean },
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.stockLocation.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Location');
      if (input.archived && before.isDefault)
        throw Errors.unprocessable('DEFAULT_LOCATION', 'The main location cannot be archived.');
      if (input.archived) {
        const held = await tx.stockLot.count({
          where: { locationId: id, quantity: { not: 0 } },
        });
        if (held)
          throw Errors.unprocessable('LOCATION_NOT_EMPTY', 'Move or count out its stock first.');
      }
      const result = await tx.stockLocation.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.archived !== undefined
            ? { archivedAt: input.archived ? (before.archivedAt ?? new Date()) : null }
            : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await tx.stockLocation.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock_location.update',
        entity: 'stock_location',
        entityId: id,
        before,
        after,
      });
      return {
        id: after.id,
        name: after.name,
        isDefault: after.isDefault,
        archived: after.archivedAt !== null,
        version: after.version,
      };
    });
  }

  // ---------------------------------------------------------------- movements

  /** One change in one transaction; the same key a second time gets the first answer (`once`). */
  private onceOnly<R>(
    user: AuthUser,
    org: OrgContext,
    request: { key: string | undefined; action: string; body: unknown },
    change: (tx: Tx) => Promise<R>,
  ): Promise<R> {
    const who = { organizationId: org.organizationId, userId: user.userId };
    return this.db.run(dbContext(user, org), (tx) => once(tx, who, request, () => change(tx)));
  }

  receive(user: AuthUser, org: OrgContext, input: ReceiveInput, key?: string) {
    return this.onceOnly(user, org, { key, action: 'stock.receive', body: input }, async (tx) => {
      await this.assertProducts(
        tx,
        org,
        input.lines.map((l) => l.productId),
      );
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      for (const l of input.lines) {
        await addStock(tx, {
          organizationId: org.organizationId,
          productId: l.productId,
          locationId,
          quantity: l.quantity,
          kind: 'receive',
          actorId: user.userId,
          expiresOn: l.expiresOn,
          lotCode: l.lotCode,
          reason: input.note,
          unitCost: l.unitCost,
        });
      }
      await sellAgain(tx, this.audit, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        productIds: input.lines.map((l) => l.productId),
        reason: 'stock_in',
      });
      return { received: input.lines.length };
    });
  }

  /** A completed delivery made to this store, for taking into stock. */
  private async deliveryToReceive(tx: Tx, org: OrgContext, deliveryId: string) {
    const d = await tx.delivery.findFirst({
      where: { id: deliveryId, contractorOrgId: org.organizationId },
      include: { lines: true },
    });
    if (!d) throw Errors.notFound('Delivery');
    if (d.status === 'draft')
      throw Errors.unprocessable('DELIVERY_NOT_COMPLETED', 'Receive it once it is completed.');
    return d;
  }

  /** Each supplier product's match among this store's items (see supplierMatches). */
  private matches(tx: Tx, org: OrgContext, supplierId: string, supplierProductIds: string[]) {
    return supplierMatches(tx, org.organizationId, supplierId, supplierProductIds);
  }

  /** What each line of a delivery will become in this store's stock, before taking it in. */
  previewDelivery(user: AuthUser, org: OrgContext, deliveryId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await this.deliveryToReceive(tx, org, deliveryId);
      const found = await this.matches(
        tx,
        org,
        d.organizationId,
        d.lines.map((l) => l.productId),
      );
      const inStock = await deliveryInStock(tx, org.organizationId, d.id);
      const pos = await posStatus(
        tx,
        org.organizationId,
        d.lines.map((l) => found.get(l.productId)?.match?.id),
      );
      return {
        received: inStock.size > 0,
        autoStockIn: await this.autoStockIn(tx, org, d.id, d.organizationId),
        // Decided 2026-12-30 (owner, issue 209): with a POS, products come from the POS only.
        canCreate: !pos.posName && orgCan(org, 'market.products.manage'),
        posName: pos.posName,
        takeOut: await this.takeOutPlan(tx, org, d, inStock, found),
        lines: d.lines
          .filter((l) => l.deliveredQuantity > 0)
          .map((l) => {
            const f = found.get(l.productId);
            return {
              supplierProductId: l.productId,
              productName: l.productName,
              deliveredQuantity: l.deliveredQuantity,
              barcodes: f?.supplier.barcodes.map((b) => b.barcode) ?? [],
              match: f?.match ?? null,
              stockStatus: pos.of(f?.match?.id),
            };
          }),
      };
    });
  }

  /**
   * Decided 2026-12-12 (owner): the delivery screen says whether Auto Stock In is on, and whether
   * it took this delivery in or corrected its stock (read back from the audit log). Decided
   * 2026-12-13 (owner, #53): "on" is for this delivery's supplier (see autoStockInOn).
   */
  private async autoStockIn(tx: Tx, org: OrgContext, deliveryId: string, supplierId: string) {
    const [on, done] = await Promise.all([
      autoStockInOn(tx, org.organizationId, supplierId),
      tx.auditLog.findMany({
        where: {
          organizationId: org.organizationId,
          entity: 'delivery',
          entityId: deliveryId,
          action: { in: [AUTO_RECEIVE, AUTO_CORRECT] },
        },
        select: { action: true },
      }),
    ]);
    return {
      on,
      received: done.some((a) => a.action === AUTO_RECEIVE),
      corrected: done.some((a) => a.action === AUTO_CORRECT),
    };
  }

  /**
   * A store takes a supplier's completed delivery into stock, from the delivered quantities.
   * Decided 2026-12-09 (owner): each line goes to the store's item with the same barcode; else to
   * the item chosen by hand (remembered), or, by an admin, to a new item made from the supplier's
   * product. What the store paid for one item is kept with the receipt, for profit.
   */
  receiveDelivery(
    user: AuthUser,
    org: OrgContext,
    deliveryId: string,
    input: ReceiveDeliveryInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await this.deliveryToReceive(tx, org, deliveryId);
      // Decided 2026-12-10 (owner): taken in again once all of it was taken out for a correction.
      if ((await deliveryInStock(tx, org.organizationId, d.id)).size)
        throw Errors.conflict('ALREADY_RECEIVED', 'This delivery is already in stock.');
      const byProduct = new Map(input.lines.map((l) => [l.supplierProductId, l]));
      const ownIds = input.lines.flatMap((l) => (l.productId ? [l.productId] : []));
      if (ownIds.length) await this.assertProducts(tx, org, ownIds);
      if (
        input.lines.some((l) => l.create && !l.productId) &&
        !orgCan(org, 'market.products.manage')
      )
        throw Errors.forbidden(
          'Only an admin can add new items. Ask an admin to take this delivery in.',
        );
      if (input.lines.some((l) => l.create && !l.productId)) {
        const { posName } = await posStatus(tx, org.organizationId, []);
        if (posName)
          throw Errors.unprocessable(
            'REGISTER_IN_POS',
            `Your products come from ${posName}. Register the new ones there first, or set them to 0.`,
          );
      }
      const found = await this.matches(
        tx,
        org,
        d.organizationId,
        d.lines.map((l) => l.productId),
      );
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      const unmatched: string[] = [];
      const plan: {
        line: (typeof d.lines)[number];
        productId: string | null;
        quantity: number;
        remember: boolean;
      }[] = [];
      for (const line of d.lines) {
        const given = byProduct.get(line.productId);
        const quantity = given?.quantity ?? line.deliveredQuantity;
        if (quantity <= 0) continue;
        const match = found.get(line.productId)?.match ?? null;
        const productId = given?.productId ?? (given?.create ? null : (match?.id ?? null));
        if (!productId && !given?.create) {
          unmatched.push(line.productName);
          continue;
        }
        plan.push({ line, productId, quantity, remember: !!given?.productId || !!given?.create });
      }
      if (unmatched.length)
        throw Errors.unprocessable(
          'PRODUCT_MATCH_NEEDED',
          `Choose which of your products these are: ${unmatched.join(', ')}.`,
        );
      let created = 0;
      const stockedIn: string[] = [];
      for (const p of plan) {
        const given = byProduct.get(p.line.productId);
        let productId = p.productId;
        if (!productId) {
          productId = await this.itemFromSupplier(
            tx,
            user,
            org,
            found.get(p.line.productId)?.supplier,
            p.line.productName,
          );
          created++;
        }
        if (p.remember) {
          await tx.supplierProductMap.upsert({
            where: {
              organizationId_supplierProductId: {
                organizationId: org.organizationId,
                supplierProductId: p.line.productId,
              },
            },
            create: {
              organizationId: org.organizationId,
              supplierOrgId: d.organizationId,
              supplierProductId: p.line.productId,
              productId,
            },
            update: { productId },
          });
        }
        stockedIn.push(productId);
        await addStock(tx, {
          organizationId: org.organizationId,
          productId,
          locationId,
          quantity: p.quantity,
          kind: 'receive',
          actorId: user.userId,
          expiresOn: given?.expiresOn,
          lotCode: given?.lotCode,
          refType: 'delivery',
          refId: d.id,
          unitCost: p.line.unitPrice,
        });
      }
      await sellAgain(tx, this.audit, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        productIds: stockedIn,
        reason: 'stock_in',
      });
      return { received: plan.length, created };
    });
  }

  /**
   * Decided 2026-12-10 (owner): once the store has asked for a correction of a delivery it took
   * into stock (whatever the supplier decides), it can take that delivery's items out again.
   * The suggestion: after an approved correction, what was taken in beyond the corrected
   * quantities; otherwise everything this delivery put in. Every figure can be changed.
   */
  private async takeOutPlan(
    tx: Tx,
    org: OrgContext,
    d: { id: string; lines: { productId: string; deliveredQuantity: number }[] },
    inStock: Map<string, number>,
    found: Awaited<ReturnType<typeof supplierMatches>>,
  ) {
    const asked = await tx.deliveryChangeRequest.findFirst({
      where: { deliveryId: d.id, contractorOrgId: org.organizationId },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    });
    if (!asked || !inStock.size) return null;
    // The corrected quantity of each store item, through the same matches as taking it in.
    const expected = new Map<string, number>();
    for (const l of d.lines) {
      const own = found.get(l.productId)?.match?.id;
      if (own) expected.set(own, (expected.get(own) ?? 0) + l.deliveredQuantity);
    }
    const products = await tx.product.findMany({
      where: { organizationId: org.organizationId, id: { in: [...inStock.keys()] } },
      select: { id: true, name: true },
    });
    const names = new Map(products.map((p) => [p.id, p.name]));
    return {
      correction: asked.status,
      lines: [...inStock].map(([productId, quantity]) => ({
        productId,
        productName: names.get(productId) ?? '',
        inStock: quantity,
        suggested:
          asked.status === 'approved'
            ? Math.max(0, quantity - (expected.get(productId) ?? 0))
            : quantity,
      })),
    };
  }

  /** Takes a delivery's items out of stock again after asking for its correction (audited). */
  takeOutDelivery(
    user: AuthUser,
    org: OrgContext,
    deliveryId: string,
    input: TakeOutDeliveryInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await this.deliveryToReceive(tx, org, deliveryId);
      const asked = await tx.deliveryChangeRequest.findFirst({
        where: { deliveryId: d.id, contractorOrgId: org.organizationId },
        select: { id: true },
      });
      if (!asked)
        throw Errors.unprocessable(
          'CORRECTION_NEEDED',
          'Ask for a correction of this delivery first, then take its items out.',
        );
      const inStock = await deliveryInStock(tx, org.organizationId, d.id);
      if (!inStock.size)
        throw Errors.conflict('NOT_IN_STOCK', 'Nothing from this delivery is in stock.');
      const errors: Record<string, string[]> = {};
      input.lines.forEach((l, i) => {
        const max = inStock.get(l.productId) ?? 0;
        if (l.quantity > max)
          errors[`lines.${i}.quantity`] = [
            max
              ? `At most ${max}: that is what this delivery put in stock.`
              : 'This delivery put none of this item in stock.',
          ];
      });
      if (Object.keys(errors).length) throw Errors.validation(errors);
      const lines = input.lines.filter((l) => l.quantity > 0);
      if (!lines.length) throw Errors.validation({ lines: ['Enter how many to take out.'] });
      const reason = input.reason?.trim() || 'Delivery correction';
      for (const l of lines) {
        await takeStock(tx, {
          organizationId: org.organizationId,
          productId: l.productId,
          quantity: l.quantity,
          kind: 'adjust',
          actorId: user.userId,
          reason,
          refType: 'delivery',
          refId: d.id,
        });
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.delivery_take_out',
        entity: 'delivery',
        entityId: d.id,
        before: Object.fromEntries(inStock),
        after: {
          takenOut: Object.fromEntries(lines.map((l) => [l.productId, l.quantity])),
          reason,
        },
      });
      const left = await deliveryInStock(tx, org.organizationId, d.id);
      return { takenOut: lines.length, stillInStock: left.size > 0 };
    });
  }

  /** A new item of this store made from a supplier's product: its name, pack and barcodes. */
  private async itemFromSupplier(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    s:
      | {
          name: string;
          packQuantity: Prisma.Decimal | number | null;
          packUnit: PackUnit | null;
          halalStatus: HalalStatus;
          barcodes: { barcode: string; unitsPerScan: number }[];
        }
      | undefined,
    fallbackName: string,
  ): Promise<string> {
    await freeSupplierOnlyBarcodes(
      tx,
      this.audit,
      actorFor(user),
      org.organizationId,
      s?.barcodes.map((b) => b.barcode) ?? [],
    );
    const taken = new Set(
      (
        await tx.productBarcode.findMany({
          where: {
            organizationId: org.organizationId,
            barcode: { in: s?.barcodes.map((b) => b.barcode) ?? [] },
          },
          select: { barcode: true },
        })
      ).map((b) => b.barcode),
    );
    const product = await tx.product.create({
      data: {
        organizationId: org.organizationId,
        name: s?.name ?? fallbackName,
        packQuantity: s?.packQuantity ?? null,
        packUnit: s?.packUnit ?? null,
        halalStatus: s?.halalStatus ?? 'unknown',
      },
      select: { id: true, name: true },
    });
    const barcodes = (s?.barcodes ?? []).filter((b) => !taken.has(b.barcode));
    if (barcodes.length)
      await tx.productBarcode.createMany({
        data: barcodes.map((b) => ({
          organizationId: org.organizationId,
          productId: product.id,
          barcode: b.barcode,
          unitsPerScan: b.unitsPerScan,
        })),
      });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'product.create',
      entity: 'product',
      entityId: product.id,
      after: {
        name: product.name,
        from: 'delivery',
        barcodes: s?.barcodes.map((b) => b.barcode) ?? [],
      },
    });
    await linkItemsTo(tx, this.audit, actorFor(user), org.organizationId, product.id);
    return product.id;
  }

  /**
   * A sale or write-off. Decided 2026-12-10 (owner): it may be for an earlier time (admins only,
   * audited), its lines may name products by barcode or product code, and an import key makes a
   * repeated import a no-op. Stock always moves now; only the sale's time is earlier.
   */
  stockOut(user: AuthUser, org: OrgContext, input: StockOutInput, key?: string) {
    const backDated = !!input.soldAt || input.lines.some((l) => l.soldAt);
    if ((backDated || input.importKey) && !orgCan(org, 'market.stock.adjust')) {
      throw Errors.forbidden('Only an admin records sales for an earlier time or imports them.');
    }
    return this.onceOnly(user, org, { key, action: 'stock.out', body: input }, async (tx) => {
      const tz =
        (
          await tx.organization.findUnique({
            where: { id: org.organizationId },
            select: { timezone: true },
          })
        )?.timezone ?? 'Asia/Seoul';
      const now = new Date();
      const errors: Record<string, string[]> = {};
      const timeOf = (text: string | undefined, field: string) => {
        if (!text) return null;
        const t = parseSaleTime(text, tz, now);
        if ('error' in t) {
          errors[field] = [t.error];
          return null;
        }
        return t;
      };
      const top = timeOf(input.soldAt, 'soldAt');
      const lines: {
        productId: string;
        quantity: number;
        lotId?: string;
        unitPrice?: number;
        time: { at: Date; timeKnown: boolean } | null;
      }[] = [];
      for (const [i, l] of input.lines.entries()) {
        const found = await this.lineProduct(tx, org.organizationId, l);
        if ('error' in found) {
          errors[`lines.${i}`] = [found.error];
          continue;
        }
        lines.push({
          productId: found.productId,
          quantity: l.quantity * found.unitsPerScan,
          lotId: l.lotId,
          unitPrice: l.unitPrice ?? found.price,
          time: timeOf(l.soldAt, `lines.${i}.soldAt`) ?? top,
        });
      }
      if (Object.keys(errors).length) throw Errors.validation(errors);

      let importId: string | null = null;
      if (input.importKey) {
        const created = await tx.saleImport.createMany({
          data: [
            {
              organizationId: org.organizationId,
              key: input.importKey,
              actorId: user.userId,
              lineCount: lines.length,
              note: input.reason ?? null,
            },
          ],
          skipDuplicates: true,
        });
        const row = await tx.saleImport.findFirstOrThrow({
          where: { organizationId: org.organizationId, key: input.importKey },
        });
        if (created.count === 0) {
          // Already imported: nothing is recorded twice.
          return {
            recorded: 0,
            short: [],
            duplicate: true,
            importId: row.id,
            importedAt: row.createdAt,
          };
        }
        importId = row.id;
      }
      // Each entry gets its own reference, so it can be found and moved as one later.
      const ref = importId
        ? { refType: 'sale_import', refId: importId }
        : { refType: 'stock_out', refId: randomUUID() };
      const short: { productId: string; short: number }[] = [];
      for (const l of lines) {
        const r = await takeStock(tx, {
          organizationId: org.organizationId,
          productId: l.productId,
          quantity: l.quantity,
          kind: input.kind,
          actorId: user.userId,
          lotId: l.lotId,
          reason: input.reason,
          unitPrice: input.kind === 'sale' ? l.unitPrice : undefined,
          occurredAt: l.time?.at,
          occurredTimeKnown: l.time?.timeKnown,
          ...ref,
        });
        if (r.short > 0) short.push({ productId: l.productId, short: r.short });
      }
      if (backDated || importId) {
        const times = lines.map((l) => (l.time?.at ?? now).getTime());
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: importId ? 'sales.import' : 'sales.record_earlier',
          entity: importId ? 'sale_import' : 'stock_out',
          entityId: ref.refId,
          after: {
            kind: input.kind,
            lines: lines.length,
            units: lines.reduce((n, l) => n + l.quantity, 0),
            soldFrom: new Date(Math.min(...times)).toISOString(),
            soldTo: new Date(Math.max(...times)).toISOString(),
            importKey: input.importKey ?? null,
          },
        });
      }
      return {
        recorded: lines.length,
        short,
        duplicate: false,
        entryId: `${ref.refType}:${ref.refId}`,
        ...(importId ? { importId } : {}),
      };
    });
  }

  /** The product a stock-out line names: by id, by barcode (box and scale labels too) or code. */
  private async lineProduct(
    tx: Tx,
    organizationId: string,
    l: { productId?: string; barcode?: string; productCode?: string },
  ): Promise<{ productId: string; unitsPerScan: number; price?: number } | { error: string }> {
    if (l.productId) {
      const p = await tx.product.findFirst({
        where: { id: l.productId, organizationId, deletedAt: null },
        select: { id: true },
      });
      return p ? { productId: p.id, unitsPerScan: 1 } : { error: 'Unknown product.' };
    }
    if (l.barcode) {
      // The form as read first, then its other written forms (UPC-A with or without a 0 in front,
      // UPC-E), as on Scan (2026-12-17).
      const others = barcodeForms(l.barcode).filter((f) => f !== l.barcode);
      const exact =
        (await tx.productBarcode.findFirst({
          where: { organizationId, barcode: l.barcode, product: { deletedAt: null } },
          select: { productId: true, unitsPerScan: true },
        })) ??
        (others.length
          ? await tx.productBarcode.findFirst({
              where: { organizationId, barcode: { in: others }, product: { deletedAt: null } },
              orderBy: { barcode: 'asc' },
              select: { productId: true, unitsPerScan: true },
            })
          : null);
      if (exact) return { productId: exact.productId, unitsPerScan: exact.unitsPerScan };
      const scale = parseScaleBarcode(l.barcode);
      if (scale) {
        const hit = await tx.productBarcode.findFirst({
          where: {
            organizationId,
            barcode: { in: scaleItemBarcodes(l.barcode) },
            product: { deletedAt: null },
          },
          orderBy: { barcode: 'desc' },
          select: { productId: true },
        });
        if (hit) return { productId: hit.productId, unitsPerScan: 1, price: scale.price };
      }
      return { error: `No product with barcode ${l.barcode}.` };
    }
    const byCode = await tx.product.findMany({
      where: {
        organizationId,
        deletedAt: null,
        productCode: { equals: l.productCode!, mode: 'insensitive' },
      },
      select: { id: true },
      take: 2,
    });
    if (byCode.length === 1) return { productId: byCode[0]!.id, unitsPerScan: 1 };
    return {
      error: byCode.length
        ? `More than one product has code ${l.productCode}; use the barcode or id.`
        : `No product with code ${l.productCode}.`,
    };
  }

  /** An admin's correction: one signed movement, audited with the reason. */
  adjust(user: AuthUser, org: OrgContext, input: AdjustInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertProducts(tx, org, [input.productId]);
      if (input.quantity > 0) {
        let locationId = await resolveLocation(tx, org.organizationId, input.locationId);
        let expiresOn: string | null = null;
        let lotCode: string | null = null;
        if (input.lotId) {
          // The batch must be this item's (decided 2026-12-22).
          const lot = await tx.stockLot.findFirst({
            where: {
              id: input.lotId,
              organizationId: org.organizationId,
              productId: input.productId,
            },
          });
          if (!lot) throw Errors.validation({ lotId: ['Unknown lot for this item.'] });
          locationId = lot.locationId;
          expiresOn = iso(lot.expiresOn);
          lotCode = lot.lotCode;
        }
        await addStock(tx, {
          organizationId: org.organizationId,
          productId: input.productId,
          locationId,
          quantity: input.quantity,
          kind: 'adjust',
          actorId: user.userId,
          expiresOn,
          lotCode,
          reason: input.reason,
        });
      } else {
        await takeStock(tx, {
          organizationId: org.organizationId,
          productId: input.productId,
          quantity: -input.quantity,
          kind: 'adjust',
          actorId: user.userId,
          lotId: input.lotId,
          reason: input.reason,
        });
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.adjust',
        entity: 'product',
        entityId: input.productId,
        after: { quantity: input.quantity, lotId: input.lotId ?? null, reason: input.reason },
      });
      return { adjusted: input.quantity };
    });
  }

  /** A count sets what is on hand at a location; differences become count movements. */
  /**
   * Store plan (decided 2026-12-06): an admin's count applies at once; an employee's count waits
   * for an admin. Either way the count is kept with what the app showed at counting time.
   */
  count(user: AuthUser, org: OrgContext, input: CountInput, key?: string) {
    const admin = orgCan(org, 'market.stock.adjust');
    return this.onceOnly(user, org, { key, action: 'stock.count', body: input }, async (tx) => {
      await this.assertProducts(
        tx,
        org,
        input.lines.map((l) => l.productId),
      );
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      const lines: CountLine[] = [];
      for (const l of input.lines) {
        const named = l.expiresOn !== undefined;
        const expiresOn = named ? (l.expiresOn ?? null) : undefined;
        lines.push({
          productId: l.productId,
          counted: l.counted,
          system: await this.onHandAt(tx, org.organizationId, l.productId, locationId),
          ...(named ? { expiresOn: expiresOn ?? null, whole: true } : {}),
        });
      }
      const differences = lines.filter((l) => l.counted !== l.system).length;
      // None on the shelf is no reason to sell it again; an employee's count need not wait.
      await sellAgain(tx, this.audit, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        productIds: lines.filter((l) => l.counted > 0).map((l) => l.productId),
        reason: 'stock_count',
      });
      const saved = await tx.stockCount.create({
        data: {
          organizationId: org.organizationId,
          locationId,
          lines: lines as unknown as Prisma.InputJsonValue,
          note: input.note ?? null,
          submittedById: user.userId,
          status: admin ? 'approved' : 'pending',
          ...(admin ? { reviewedById: user.userId, reviewedAt: new Date() } : {}),
        },
      });
      if (!admin) {
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'stock.count_submit',
          entity: 'stock_count',
          entityId: saved.id,
          after: { lines },
        });
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: (await this.notifications.adminsAndManagers(tx, org.organizationId)).filter(
            (id) => id !== user.userId,
          ),
          type: 'stock.count_submitted',
          payload: { countId: saved.id, differences },
        });
        return { id: saved.id, status: 'pending', counted: lines.length, differences, changed: [] };
      }
      const changed = await this.applyCount(tx, user, org, locationId, lines, saved.id);
      return { id: saved.id, status: 'approved', counted: lines.length, differences, changed };
    });
  }

  private async onHandAt(tx: Tx, organizationId: string, productId: string, locationId: string) {
    const lots = await tx.stockLot.findMany({
      where: { organizationId, productId, locationId },
      select: { quantity: true },
    });
    return lots.reduce((s, x) => s + x.quantity, 0);
  }

  /** Quantity of the lot with this expiry and no lot code, or 0 when that lot does not exist yet. */
  private async lotOnHand(
    tx: Tx,
    organizationId: string,
    productId: string,
    locationId: string,
    expiresOn: string | null,
  ) {
    const lot = await tx.stockLot.findFirst({
      where: {
        organizationId,
        productId,
        locationId,
        expiresOn: lotDay(expiresOn),
        lotCode: null,
      },
      select: { quantity: true },
    });
    return lot?.quantity ?? 0;
  }

  /**
   * Applies counted - system to today's stock, so sales and deliveries made since the count are
   * kept. For an admin's own count system is today's stock, so the result is the counted number.
   *
   * A line with `expiresOn` (null included) sets the one lot with that expiry and no lot code,
   * creating it when the count adds units. A line without `expiresOn` sets the location's whole
   * on-hand (decided 2026-12-15): a reduction is taken from the soonest-expiring lot first, lots
   * with no date last, and each lot stops at 0. Since 2026-12-22 every lot below zero goes back to 0
   * first, whatever the count, then the rest is added to the lot with no expiry date and no lot
   * code. Every change is a stock movement; lot rows are not removed. The take never exceeds the
   * positive lots, so a count does not record a shortfall and Needs count stays cleared.
   */
  private async applyCount(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    locationId: string,
    lines: CountLine[],
    countId: string,
  ) {
    const changes: {
      productId: string;
      before: number;
      counted: number;
      expiresOn?: string | null;
    }[] = [];
    for (const l of lines) {
      if (l.expiresOn !== undefined && l.whole) {
        const moved = await this.applyDatedCount(tx, user, org, locationId, l, countId);
        if (moved) changes.push(moved);
        continue;
      }
      if (l.expiresOn !== undefined) {
        const moved = await this.applyLotCount(tx, user, org, locationId, l, countId);
        if (moved) changes.push(moved);
        continue;
      }
      const before = await this.onHandAt(tx, org.organizationId, l.productId, locationId);
      // The shelf's total after this count: what was counted, plus any sales or deliveries
      // since (an employee's count waits for approval). Never below 0.
      const target = Math.max(0, l.counted + (before - l.system));
      const where = { organizationId: org.organizationId, productId: l.productId, locationId };
      const move = {
        ...where,
        kind: 'count' as const,
        actorId: user.userId,
        reason: 'Stock count',
        refType: 'stock_count',
        refId: countId,
      };
      let touched = false;
      // Decided 2026-12-22: a count is the truth for the shelf. Lots that went below zero (old
      // short sales) go back to 0 first, so no batch is left positive beside a negative one
      // (that showed stock as expiring on an empty shelf).
      const negative = await tx.stockLot.findMany({ where: { ...where, quantity: { lt: 0 } } });
      for (const lot of negative) {
        await addStock(tx, {
          ...move,
          quantity: -lot.quantity,
          expiresOn: iso(lot.expiresOn),
          lotCode: lot.lotCode,
        });
        touched = true;
      }
      const positive = (
        await tx.stockLot.findMany({ where: { ...where, quantity: { gt: 0 } } })
      ).reduce((sum, lot) => sum + lot.quantity, 0);
      if (target < positive) {
        // Soonest expiry first, undated last (takeStock). All of it is on the shelf, so nothing
        // is recorded short and Needs count stays cleared.
        await takeStock(tx, { ...move, quantity: positive - target });
        touched = true;
      } else if (target > positive) {
        await addStock(tx, {
          ...move,
          quantity: target - positive,
          expiresOn: null,
          lotCode: null,
        });
        touched = true;
      }
      const moved = target - before;
      if (touched || moved !== 0) changes.push({ productId: l.productId, before, counted: target });
    }
    if (changes.length) {
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.count',
        entity: 'stock_location',
        entityId: locationId,
        after: { changes, countId },
      });
    }
    return changes;
  }

  /**
   * Decided 2026-12-20 (owner): a count with an expiry date is the real amount on the shelf, all
   * with that date. The product's total at the location becomes the counted number (plus any
   * sales or deliveries since an employee counted, as counted - system), on the lot with that
   * expiry and no lot code. Every other lot, negative ones from short sales included, goes to 0.
   * Every change is a count movement; lot rows are not removed, and nothing is recorded short.
   */
  private async applyDatedCount(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    locationId: string,
    l: CountLine,
    countId: string,
  ) {
    const expiresOn = l.expiresOn ?? null;
    const where = { organizationId: org.organizationId, productId: l.productId, locationId };
    const before = await this.onHandAt(tx, org.organizationId, l.productId, locationId);
    const target = Math.max(0, l.counted + (before - l.system));
    const move = { kind: 'count' as const, actorId: user.userId, reason: 'Stock count' };
    const ref = { refType: 'stock_count', refId: countId };
    const day = lotDay(expiresOn)?.getTime() ?? null;
    const isTarget = (lot: { expiresOn: Date | null; lotCode: string | null }) =>
      lot.lotCode === null && (lot.expiresOn?.getTime() ?? null) === day;
    const lots = await tx.stockLot.findMany({ where });
    let moved = false;
    for (const lot of lots) {
      if (isTarget(lot) || lot.quantity === 0) continue;
      moved = true;
      if (lot.quantity > 0) {
        await takeStock(tx, {
          ...where,
          ...move,
          ...ref,
          quantity: lot.quantity,
          lotId: lot.id,
        });
      } else {
        await addStock(tx, {
          ...where,
          ...move,
          ...ref,
          quantity: -lot.quantity,
          expiresOn: iso(lot.expiresOn),
          lotCode: lot.lotCode,
        });
      }
    }
    const current = await this.lotOnHand(
      tx,
      org.organizationId,
      l.productId,
      locationId,
      expiresOn,
    );
    const diff = target - current;
    if (diff > 0) {
      await addStock(tx, { ...where, ...move, ...ref, quantity: diff, expiresOn, lotCode: null });
    } else if (diff < 0) {
      const lot = (await tx.stockLot.findMany({ where })).find(isTarget);
      if (lot) await takeStock(tx, { ...where, ...move, ...ref, quantity: -diff, lotId: lot.id });
    }
    if (!moved && diff === 0) return null;
    return { productId: l.productId, before, counted: target, expiresOn };
  }

  /**
   * Lines saved before 2026-12-20 only (no `whole`): sets one lot to the counted number (as a
   * difference from what that lot showed), and leaves
   * every other lot alone. The lot is the one Stock in uses: this expiry, no lot code. Null
   * expiry is the lot with no expiry date. A missing lot is created when the count adds units.
   */
  private async applyLotCount(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    locationId: string,
    l: CountLine,
    countId: string,
  ) {
    const expiresOn = l.expiresOn ?? null;
    const before = await this.onHandAt(tx, org.organizationId, l.productId, locationId);
    const diff = l.counted - l.system;
    if (diff > 0) {
      await addStock(tx, {
        organizationId: org.organizationId,
        productId: l.productId,
        locationId,
        quantity: diff,
        kind: 'count',
        actorId: user.userId,
        expiresOn,
        lotCode: null,
        reason: 'Stock count',
        refType: 'stock_count',
        refId: countId,
      });
    } else if (diff < 0) {
      const lot = await tx.stockLot.findFirst({
        where: {
          organizationId: org.organizationId,
          productId: l.productId,
          locationId,
          expiresOn: lotDay(expiresOn),
          lotCode: null,
        },
      });
      // A missing lot is not filled from other batches. takeStock on a named lot stops at 0.
      if (lot) {
        await takeStock(tx, {
          organizationId: org.organizationId,
          productId: l.productId,
          locationId,
          quantity: -diff,
          kind: 'count',
          actorId: user.userId,
          lotId: lot.id,
          reason: 'Stock count',
          refType: 'stock_count',
          refId: countId,
        });
      }
    }
    if (diff === 0) return null;
    return { productId: l.productId, before, counted: before + diff, expiresOn };
  }

  /** Counts waiting for an admin (or all recent ones), with product names and differences. */
  counts(user: AuthUser, org: OrgContext, q: CountsQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.stockCount.findMany({
        where: {
          organizationId: org.organizationId,
          ...(q.status ? { status: q.status } : {}),
          // An employee sees only their own counts.
          ...(orgCan(org, 'market.stock.adjust') ? {} : { submittedById: user.userId }),
        },
        orderBy: { submittedAt: 'desc' },
        take: 50,
        include: { location: { select: { id: true, name: true } } },
      });
      const lineSets = rows.map((r) => r.lines as unknown as CountLine[]);
      const productIds = [...new Set(lineSets.flat().map((l) => l.productId))];
      const userIds = [...new Set(rows.flatMap((r) => [r.submittedById, r.reviewedById ?? '']))];
      const [products, users] = await Promise.all([
        tx.product.findMany({
          where: { organizationId: org.organizationId, id: { in: productIds } },
          select: { id: true, name: true },
        }),
        tx.user.findMany({
          where: { id: { in: userIds.filter(Boolean) } },
          select: { id: true, name: true },
        }),
      ]);
      const name = (list: { id: string; name: string }[], id: string | null) =>
        list.find((x) => x.id === id)?.name ?? null;
      return {
        items: rows.map((r, i) => ({
          id: r.id,
          status: r.status,
          location: r.location,
          note: r.note,
          submittedBy: { id: r.submittedById, name: name(users, r.submittedById) },
          submittedAt: r.submittedAt,
          reviewedBy: r.reviewedById
            ? { id: r.reviewedById, name: name(users, r.reviewedById) }
            : null,
          reviewedAt: r.reviewedAt,
          reviewNote: r.reviewNote,
          lines: lineSets[i]!.map((l) => ({
            ...l,
            productName: name(products, l.productId),
            difference: l.counted - l.system,
          })),
          version: r.version,
        })),
      };
    });
  }

  /** An admin approves (applies) or rejects an employee's count; audited, once only. */
  reviewCount(
    user: AuthUser,
    org: OrgContext,
    id: string,
    input: { approve: boolean; note?: string },
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const c = await tx.stockCount.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!c) throw Errors.notFound('Count');
      if (c.status !== 'pending')
        throw Errors.conflict('NOT_PENDING', `This count is already ${c.status}.`);
      const done = await tx.stockCount.updateMany({
        where: { id, status: 'pending', version: c.version },
        data: {
          status: input.approve ? 'approved' : 'rejected',
          reviewedById: user.userId,
          reviewedAt: new Date(),
          reviewNote: input.note ?? null,
          version: { increment: 1 },
        },
      });
      if (done.count !== 1) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: input.approve ? 'stock.count_approve' : 'stock.count_reject',
        entity: 'stock_count',
        entityId: id,
        before: { status: 'pending' },
        after: { status: input.approve ? 'approved' : 'rejected', note: input.note ?? null },
      });
      const changed = input.approve
        ? await this.applyCount(
            tx,
            user,
            org,
            c.locationId,
            c.lines as unknown as CountLine[],
            c.id,
          )
        : [];
      if (c.submittedById !== user.userId)
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: [c.submittedById],
          type: input.approve ? 'stock.count_approved' : 'stock.count_rejected',
          payload: { countId: id, note: input.note ?? null },
        });
      return { id, status: input.approve ? 'approved' : 'rejected', changed };
    });
  }

  movements(user: AuthUser, org: OrgContext, q: MovementsQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.stockMovement.findMany({
        where: {
          organizationId: org.organizationId,
          ...(q.product_id ? { productId: q.product_id } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: q.limit,
        include: {
          product: { select: { id: true, name: true } },
          lot: { select: { expiresOn: true, lotCode: true } },
        },
      });
      return {
        items: rows.map((m) => ({
          id: m.id,
          kind: m.kind,
          quantity: m.quantity,
          shortQuantity: m.shortQuantity,
          product: m.product,
          expiresOn: iso(m.lot?.expiresOn ?? null),
          lotCode: m.lot?.lotCode ?? null,
          reason: m.reason,
          refType: m.refType,
          refId: m.refId,
          actorId: m.actorId,
          createdAt: m.createdAt,
        })),
        nextCursor: null,
      };
    });
  }

  expiring(user: AuthUser, org: OrgContext, q: ExpiringQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      const today = localDate(o.timezone);
      // Omitted days: the organization's window (null stores the default of 7).
      const days = q.days ?? nearExpiryWindow(o.nearExpiryDays);
      const until = addDays(today, days);
      const lots = await tx.stockLot.findMany({
        where: {
          organizationId: org.organizationId,
          quantity: { gt: 0 },
          expiresOn: { not: null, lte: new Date(`${until}T00:00:00Z`) },
        },
        orderBy: [{ expiresOn: 'asc' }, { product: { name: 'asc' } }],
        include: {
          product: { select: { id: true, name: true } },
          location: { select: { id: true, name: true } },
        },
      });
      const cuts = orgCan(org, 'market.products.manage')
        ? await this.cutBasis(tx, org, o.timezone, [...new Set(lots.map((l) => l.productId))])
        : null;
      // Units of each product in batches that expire before the one being looked at.
      const ahead = new Map<string, number>();
      return {
        windowDays: days,
        items: lots.map((l) => {
          const expiresOn = iso(l.expiresOn)!;
          const daysLeft = daysUntilExpiry(l.expiresOn!, today);
          const basis = cuts?.get(l.productId);
          const cut = basis
            ? suggestMarkdown({
                ahead: ahead.get(l.productId) ?? 0,
                quantity: l.quantity,
                daysLeft,
                perDay: basis.perDay,
                regular: basis.regular,
                onSale: basis.sale?.salePrice ?? null,
                expiresOn,
              })
            : null;
          if (daysLeft >= 0) ahead.set(l.productId, (ahead.get(l.productId) ?? 0) + l.quantity);
          return {
            lotId: l.id,
            product: l.product,
            location: l.location,
            quantity: l.quantity,
            expiresOn,
            lotCode: l.lotCode,
            daysLeft,
            expired: daysLeft < 0,
            price: basis?.regular ?? null,
            sale: basis?.sale ?? null,
            markdown: cut
              ? {
                  ...cut,
                  belowCost: basis!.cost === null ? null : cut.salePrice < basis!.cost,
                }
              : null,
          };
        }),
        nextCursor: null,
      };
    });
  }

  /**
   * Decided 2026-12-30: what a price cut is worked out from, per product: its pace, its price, the
   * sale in force and, for people who may see sales, what it was last bought for.
   */
  private async cutBasis(tx: Tx, org: OrgContext, tz: string, ids: string[]) {
    const organizationId = org.organizationId;
    const now = new Date();
    const basis = new Map<
      string,
      {
        perDay: number;
        regular: number | null;
        sale: { salePrice: number; until: string | null } | null;
        cost: number | null;
      }
    >();
    if (ids.length === 0) return basis;
    const { days, sold } = await salesPace(tx, organizationId, tz, now);
    const productId = { in: ids };
    const prices = await tx.productPrice.findMany({
      where: { organizationId, productId, effectiveFrom: { lte: now } },
      distinct: ['productId'],
      orderBy: [{ productId: 'asc' }, { effectiveFrom: 'desc' }, { createdAt: 'desc' }],
      select: { productId: true, unitPrice: true },
    });
    const sales = await tx.productSale.findMany({
      where: {
        organizationId,
        productId,
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      distinct: ['productId'],
      orderBy: [{ productId: 'asc' }, { startsAt: 'desc' }, { createdAt: 'desc' }],
      select: { productId: true, salePrice: true, endsAt: true },
    });
    const costs = orgCan(org, 'market.sales.read')
      ? await tx.stockMovement.findMany({
          where: { organizationId, productId, kind: 'receive', unitCost: { not: null } },
          distinct: ['productId'],
          orderBy: [{ productId: 'asc' }, { createdAt: 'desc' }],
          select: { productId: true, unitCost: true },
        })
      : [];
    const price = new Map(prices.map((p) => [p.productId, p.unitPrice]));
    const sale = new Map(sales.map((s) => [s.productId, s]));
    const cost = new Map(costs.map((c) => [c.productId, c.unitCost]));
    for (const id of ids) {
      const s = sale.get(id);
      basis.set(id, {
        perDay: (sold.get(id) ?? 0) / days,
        regular: price.get(id) ?? null,
        sale: s ? { salePrice: s.salePrice, until: lastSaleDay(s.endsAt) } : null,
        cost: cost.get(id) ?? null,
      });
    }
    return basis;
  }

  /**
   * Decided 2026-12-19 (owner): fixes the expiry date of one batch that was logged by mistake.
   * Only the date changes; quantity and movements stay. Expiry alerts for the batch start again
   * from the new date. Audited with the old and new date.
   */
  setLotExpiry(user: AuthUser, org: OrgContext, lotId: string, input: LotExpiryInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.stockLot.findFirst({
        where: { id: lotId, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Batch');
      if (iso(before.expiresOn) !== input.was)
        throw Errors.conflict(
          'LOT_CHANGED',
          'This batch was changed by someone else. Reload and try again.',
        );
      const expiresOn = new Date(`${input.expiresOn}T00:00:00Z`);
      const result = await tx.stockLot.updateMany({
        where: {
          id: lotId,
          organizationId: org.organizationId,
          expiresOn: before.expiresOn,
        },
        data: { expiresOn, alertedDays: null },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await tx.stockLot.findUniqueOrThrow({
        where: { id: lotId },
        include: {
          product: { select: { id: true, name: true } },
          location: { select: { id: true, name: true } },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock_lot.expiry',
        entity: 'stock_lot',
        entityId: lotId,
        before: { expiresOn: iso(before.expiresOn), productId: before.productId },
        after: {
          expiresOn: input.expiresOn,
          productId: before.productId,
          reason: input.reason ?? null,
        },
      });
      const o = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      const daysLeft = daysUntilExpiry(expiresOn, localDate(o.timezone));
      return {
        lotId: after.id,
        product: after.product,
        location: after.location,
        quantity: after.quantity,
        expiresOn: input.expiresOn,
        lotCode: after.lotCode,
        daysLeft,
        expired: daysLeft < 0,
      };
    });
  }

  settings(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      return {
        expiryAlertDays: o.expiryAlertDays,
        autoReceiveDeliveries: o.autoReceiveDeliveries,
        nearExpiryDays: o.nearExpiryDays,
        posName: o.posName,
      };
    });
  }

  /** Expiry alert days and, decided 2026-12-11 (owner), whether accepted deliveries go into stock. */
  updateSettings(
    user: AuthUser,
    org: OrgContext,
    input: {
      expiryAlertDays?: number[];
      autoReceiveDeliveries?: boolean;
      nearExpiryDays?: number | null;
      posName?: string | null;
    },
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
      });
      const sorted = input.expiryAlertDays
        ? [...input.expiryAlertDays].sort((a, b) => b - a)
        : before.expiryAlertDays;
      const auto = input.autoReceiveDeliveries ?? before.autoReceiveDeliveries;
      const near =
        input.nearExpiryDays === undefined ? before.nearExpiryDays : input.nearExpiryDays;
      const posName = input.posName === undefined ? before.posName : input.posName;
      await tx.organization.update({
        where: { id: org.organizationId },
        data: {
          expiryAlertDays: sorted,
          autoReceiveDeliveries: auto,
          nearExpiryDays: near,
          posName,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.settings',
        entity: 'organization',
        entityId: org.organizationId,
        before: {
          expiryAlertDays: before.expiryAlertDays,
          autoReceiveDeliveries: before.autoReceiveDeliveries,
          nearExpiryDays: before.nearExpiryDays,
          posName: before.posName,
        },
        after: {
          expiryAlertDays: sorted,
          autoReceiveDeliveries: auto,
          nearExpiryDays: near,
          posName,
        },
      });
      return {
        expiryAlertDays: sorted,
        autoReceiveDeliveries: auto,
        nearExpiryDays: near,
        posName,
      };
    });
  }

  /**
   * Decided 2026-12-13 (owner, issue #53): Auto Stock In for one supplier this store buys from (an
   * approved link). A delivery from that supplier then goes into stock by itself when it is
   * confirmed, and an approved correction moves that stock; other suppliers are not touched. Every
   * supplier starts off. Store admins only (market.stock.settings); audited.
   */
  setSupplierAutoStockIn(user: AuthUser, org: OrgContext, supplierId: string, on: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await tx.contractorLink.findFirst({
        where: {
          organizationId: supplierId,
          contractorOrgId: org.organizationId,
          status: 'approved',
        },
        select: { id: true },
      });
      if (!link) throw Errors.notFound('Supplier');
      const key = { organizationId: org.organizationId, supplierOrgId: supplierId };
      const before = await tx.storeSupplierAutoStockIn.findUnique({
        where: { organizationId_supplierOrgId: key },
        select: { autoStockIn: true },
      });
      await tx.storeSupplierAutoStockIn.upsert({
        where: { organizationId_supplierOrgId: key },
        create: { ...key, autoStockIn: on },
        update: { autoStockIn: on },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.supplier_auto_stock_in',
        entity: 'supplier',
        entityId: supplierId,
        before: { autoStockIn: before?.autoStockIn ?? false },
        after: { autoStockIn: on },
      });
      return { supplierId, autoStockIn: on };
    });
  }

  /**
   * Hourly job: lots that reached an alert threshold (or expired) tell the organization's
   * admins, each threshold once per lot. The same run also posts one daily count of lots
   * inside the near-expiry window and lots already expired (at most one per organization
   * per local day).
   */
  async sendExpiryAlerts(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: { in: ['contractor', 'distributor'] } },
        select: { id: true, timezone: true, expiryAlertDays: true, nearExpiryDays: true },
      }),
    );
    let sent = 0;
    for (const o of orgs) {
      sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const today = localDate(o.timezone, now);
        let n = 0;
        let admins: string[] | null = null;
        const adminsOf = async () =>
          (admins ??= await this.notifications.adminsAndManagers(tx, o.id));
        if (o.expiryAlertDays.length) {
          const widest = Math.max(...o.expiryAlertDays);
          const lots = await tx.stockLot.findMany({
            where: {
              organizationId: o.id,
              quantity: { gt: 0 },
              expiresOn: { not: null, lte: new Date(`${addDays(today, widest)}T00:00:00Z`) },
            },
            include: { product: { select: { name: true } } },
          });
          for (const lot of lots) {
            const daysLeft = daysUntilExpiry(lot.expiresOn!, today);
            // The tightest threshold this lot has reached; -1 means expired.
            const reached =
              daysLeft < 0 ? -1 : Math.min(...o.expiryAlertDays.filter((d) => d >= daysLeft));
            if (!Number.isFinite(reached)) continue;
            if (lot.alertedDays !== null && lot.alertedDays <= reached) continue;
            await this.notifications.notify(tx, {
              organizationId: o.id,
              userIds: await adminsOf(),
              type: daysLeft < 0 ? 'stock.expired' : 'stock.expiring',
              payload: {
                lotId: lot.id,
                productId: lot.productId,
                item: lot.product.name,
                quantity: lot.quantity,
                expiresOn: iso(lot.expiresOn),
                daysLeft,
              },
              dedupeKey: `stock:${lot.id}:${reached}`,
            });
            await tx.stockLot.update({ where: { id: lot.id }, data: { alertedDays: reached } });
            n += 1;
          }
        }
        n += await this.sendDailyNearExpiry(tx, o, today, adminsOf);
        return n;
      });
    }
    return sent;
  }

  /**
   * One notice per organization per local day: how many lots expire within the window and
   * how many are already expired. A second run the same day writes nothing.
   */
  private async sendDailyNearExpiry(
    tx: Tx,
    o: { id: string; nearExpiryDays: number | null },
    today: string,
    adminsOf: () => Promise<string[]>,
  ): Promise<number> {
    const days = nearExpiryWindow(o.nearExpiryDays);
    const lots = await tx.stockLot.findMany({
      where: {
        organizationId: o.id,
        quantity: { gt: 0 },
        expiresOn: { not: null, lte: new Date(`${addDays(today, days)}T00:00:00Z`) },
      },
      select: { expiresOn: true },
    });
    let near = 0;
    let expired = 0;
    for (const lot of lots) {
      if (daysUntilExpiry(lot.expiresOn!, today) < 0) expired += 1;
      else near += 1;
    }
    if (near + expired === 0) return 0;
    const dedupeKey = `near-expiry:${o.id}:${today}`;
    // Notifications are readable only by their recipient. The job runs as no user, so look
    // as one admin: one row for them means this day was already sent.
    const admins = await adminsOf();
    if (!admins.length) return 0;
    await switchUser(tx, admins[0]!);
    const already = await tx.notification.findFirst({
      where: { userId: admins[0], dedupeKey },
      select: { id: true },
    });
    await switchUser(tx, '');
    if (already) return 0;
    await this.notifications.notify(tx, {
      organizationId: o.id,
      userIds: await adminsOf(),
      type: 'stock.near_expiry',
      payload: { near, expired, days, date: today },
      dedupeKey,
    });
    return 1;
  }
}
