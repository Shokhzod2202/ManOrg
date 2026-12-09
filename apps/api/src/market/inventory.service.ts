import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext, orgCan } from '../common/request-context';
import { addDays, localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type HalalStatus, type PackUnit, type Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  type AdjustInput,
  type CountInput,
  type CountsQuery,
  type ExpiringQuery,
  type MovementsQuery,
  type ReceiveDeliveryInput,
  type ReceiveInput,
  type StockOutInput,
  type StockQuery,
} from './inventory.schemas';
import { addStock, defaultLocation, resolveLocation, takeStock } from './stock-ledger';
import { parseSaleTime } from './sale-time';
import { parseScaleBarcode, scaleItemBarcodes } from './scale-barcode';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/**
 * Store platform M3 (docs/store/DESIGN.md section 6): stock on hand by lot and expiry,
 * receiving (by hand or from a supplier's delivery), sales and write-offs, counts, admin
 * corrections, the movement history, expiry alerts and their settings.
 */
/** One line of a stock count: what was counted and what the app showed at that moment. */
interface CountLine {
  productId: string;
  counted: number;
  system: number;
}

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
          ...(q.q
            ? {
                OR: [
                  { name: { contains: q.q, mode: 'insensitive' as const } },
                  { productCode: { contains: q.q, mode: 'insensitive' as const } },
                  { barcodes: { some: { barcode: q.q } } },
                  // A scale label finds the item by its item code (decided 2026-12-09).
                  ...(scaleItemBarcodes(q.q).length
                    ? [{ barcodes: { some: { barcode: { in: scaleItemBarcodes(q.q) } } } }]
                    : []),
                ],
              }
            : {}),
        },
        orderBy: [{ name: 'asc' }],
        select: {
          id: true,
          name: true,
          productCode: true,
          typeId: true,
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
      return {
        items: products.map((p) => {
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

  receive(user: AuthUser, org: OrgContext, input: ReceiveInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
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

  /**
   * Decided 2026-12-09 (owner): a supplier's product and a store's item are the same when they
   * share a barcode, whatever their names or codes; a match chosen by hand is remembered too.
   * Reads the supplier's products (name, pack, barcodes) and finds this store's match for each.
   */
  private async matches(tx: Tx, org: OrgContext, supplierId: string, supplierProductIds: string[]) {
    await switchOrganization(tx, supplierId);
    const theirs = await tx.product.findMany({
      where: { organizationId: supplierId, id: { in: supplierProductIds } },
      select: {
        id: true,
        name: true,
        packQuantity: true,
        packUnit: true,
        halalStatus: true,
        barcodes: { select: { barcode: true, unitsPerScan: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    await switchOrganization(tx, org.organizationId);
    const codes = theirs.flatMap((p) => p.barcodes.map((b) => b.barcode));
    const [ours, maps] = await Promise.all([
      tx.productBarcode.findMany({
        where: {
          organizationId: org.organizationId,
          barcode: { in: codes },
          product: { deletedAt: null },
        },
        select: { barcode: true, product: { select: { id: true, name: true } } },
      }),
      tx.supplierProductMap.findMany({
        where: {
          organizationId: org.organizationId,
          supplierProductId: { in: supplierProductIds },
        },
        select: { supplierProductId: true, productId: true },
      }),
    ]);
    const names = new Map(
      (
        await tx.product.findMany({
          where: {
            organizationId: org.organizationId,
            deletedAt: null,
            id: { in: maps.map((m) => m.productId) },
          },
          select: { id: true, name: true },
        })
      ).map((p) => [p.id, p]),
    );
    const byBarcode = new Map(ours.map((b) => [b.barcode, b.product]));
    const remembered = new Map(
      maps.flatMap((m) => {
        const p = names.get(m.productId);
        return p ? [[m.supplierProductId, p] as const] : [];
      }),
    );
    return new Map(
      theirs.map((p) => {
        const hit = p.barcodes.map((b) => byBarcode.get(b.barcode)).find((x) => x);
        const known = remembered.get(p.id);
        const match = hit
          ? { id: hit.id, name: hit.name, by: 'barcode' as const }
          : known
            ? { id: known.id, name: known.name, by: 'remembered' as const }
            : null;
        return [p.id, { supplier: p, match }];
      }),
    );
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
      const already = await tx.stockMovement.findFirst({
        where: { organizationId: org.organizationId, refType: 'delivery', refId: d.id },
        select: { id: true },
      });
      return {
        received: !!already,
        canCreate: orgCan(org, 'market.products.manage'),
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
            };
          }),
      };
    });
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
      const already = await tx.stockMovement.findFirst({
        where: { organizationId: org.organizationId, refType: 'delivery', refId: d.id },
        select: { id: true },
      });
      if (already) throw Errors.conflict('ALREADY_RECEIVED', 'This delivery is already in stock.');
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
      return { received: plan.length, created };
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
    return product.id;
  }

  /**
   * A sale or write-off. Decided 2026-12-10 (owner): it may be for an earlier time (admins only,
   * audited), its lines may name products by barcode or product code, and an import key makes a
   * repeated import a no-op. Stock always moves now; only the sale's time is earlier.
   */
  stockOut(user: AuthUser, org: OrgContext, input: StockOutInput) {
    const backDated = !!input.soldAt || input.lines.some((l) => l.soldAt);
    if ((backDated || input.importKey) && !orgCan(org, 'market.stock.adjust')) {
      throw Errors.forbidden('Only an admin records sales for an earlier time or imports them.');
    }
    return this.db.run(dbContext(user, org), async (tx) => {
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
      const exact = await tx.productBarcode.findFirst({
        where: { organizationId, barcode: l.barcode, product: { deletedAt: null } },
        select: { productId: true, unitsPerScan: true },
      });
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
          const lot = await tx.stockLot.findFirst({
            where: { id: input.lotId, organizationId: org.organizationId },
          });
          if (!lot) throw Errors.validation({ lotId: ['Unknown lot.'] });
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
  count(user: AuthUser, org: OrgContext, input: CountInput) {
    const admin = orgCan(org, 'market.stock.adjust');
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertProducts(
        tx,
        org,
        input.lines.map((l) => l.productId),
      );
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      const lines: CountLine[] = [];
      for (const l of input.lines) {
        lines.push({
          productId: l.productId,
          counted: l.counted,
          system: await this.onHandAt(tx, org.organizationId, l.productId, locationId),
        });
      }
      const differences = lines.filter((l) => l.counted !== l.system).length;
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
          userIds: (await this.notifications.admins(tx, org.organizationId)).filter(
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

  /**
   * Applies counted - system to today's stock, so sales and deliveries made since the count are
   * kept. For an admin's own count system is today's stock, so the result is the counted number.
   */
  private async applyCount(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    locationId: string,
    lines: CountLine[],
    countId: string,
  ) {
    const changes: { productId: string; before: number; counted: number }[] = [];
    for (const l of lines) {
      const before = await this.onHandAt(tx, org.organizationId, l.productId, locationId);
      const diff = l.counted - l.system;
      if (diff > 0) {
        // Lots that went below zero (a shortfall) are filled back to zero first.
        let left = diff;
        const negative = await tx.stockLot.findMany({
          where: {
            organizationId: org.organizationId,
            productId: l.productId,
            locationId,
            quantity: { lt: 0 },
          },
        });
        const parts: { quantity: number; expiresOn: string | null; lotCode: string | null }[] = [];
        for (const lot of negative) {
          const fill = Math.min(left, -lot.quantity);
          if (fill > 0)
            parts.push({ quantity: fill, expiresOn: iso(lot.expiresOn), lotCode: lot.lotCode });
          left -= fill;
        }
        if (left > 0) parts.push({ quantity: left, expiresOn: null, lotCode: null });
        for (const part of parts) {
          await addStock(tx, {
            organizationId: org.organizationId,
            productId: l.productId,
            locationId,
            quantity: part.quantity,
            kind: 'count',
            actorId: user.userId,
            expiresOn: part.expiresOn,
            lotCode: part.lotCode,
            reason: 'Stock count',
            refType: 'stock_count',
            refId: countId,
          });
        }
      } else if (diff < 0) {
        await takeStock(tx, {
          organizationId: org.organizationId,
          productId: l.productId,
          locationId,
          quantity: -diff,
          kind: 'count',
          actorId: user.userId,
          reason: 'Stock count',
          refType: 'stock_count',
          refId: countId,
        });
      }
      if (diff !== 0) changes.push({ productId: l.productId, before, counted: before + diff });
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
      const until = addDays(localDate(o.timezone), q.days);
      const lots = await tx.stockLot.findMany({
        where: {
          organizationId: org.organizationId,
          quantity: { gt: 0 },
          expiresOn: { not: null, lte: new Date(`${until}T00:00:00Z`) },
        },
        orderBy: [{ expiresOn: 'asc' }],
        include: {
          product: { select: { id: true, name: true } },
          location: { select: { id: true, name: true } },
        },
      });
      const today = localDate(o.timezone);
      return {
        items: lots.map((l) => ({
          lotId: l.id,
          product: l.product,
          location: l.location,
          quantity: l.quantity,
          expiresOn: iso(l.expiresOn),
          lotCode: l.lotCode,
          expired: iso(l.expiresOn)! < today,
        })),
        nextCursor: null,
      };
    });
  }

  settings(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      return { expiryAlertDays: o.expiryAlertDays };
    });
  }

  updateSettings(user: AuthUser, org: OrgContext, days: number[]) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
      });
      const sorted = [...days].sort((a, b) => b - a);
      await tx.organization.update({
        where: { id: org.organizationId },
        data: { expiryAlertDays: sorted, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.settings',
        entity: 'organization',
        entityId: org.organizationId,
        before: { expiryAlertDays: before.expiryAlertDays },
        after: { expiryAlertDays: sorted },
      });
      return { expiryAlertDays: sorted };
    });
  }

  /**
   * Daily job: lots that reached an alert threshold (or expired) tell the organization's admins,
   * each threshold once per lot.
   */
  async sendExpiryAlerts(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: { in: ['contractor', 'distributor'] } },
        select: { id: true, timezone: true, expiryAlertDays: true },
      }),
    );
    let sent = 0;
    for (const o of orgs) {
      if (!o.expiryAlertDays.length) continue;
      sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const today = localDate(o.timezone, now);
        const widest = Math.max(...o.expiryAlertDays);
        const lots = await tx.stockLot.findMany({
          where: {
            organizationId: o.id,
            quantity: { gt: 0 },
            expiresOn: { not: null, lte: new Date(`${addDays(today, widest)}T00:00:00Z`) },
          },
          include: { product: { select: { name: true } } },
        });
        let n = 0;
        let admins: string[] | null = null;
        for (const lot of lots) {
          const daysLeft = Math.round(
            (lot.expiresOn!.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
          );
          // The tightest threshold this lot has reached; -1 means expired.
          const reached =
            daysLeft < 0 ? -1 : Math.min(...o.expiryAlertDays.filter((d) => d >= daysLeft));
          if (!Number.isFinite(reached)) continue;
          if (lot.alertedDays !== null && lot.alertedDays <= reached) continue;
          admins ??= await this.notifications.admins(tx, o.id);
          await this.notifications.notify(tx, {
            organizationId: o.id,
            userIds: admins,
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
        return n;
      });
    }
    return sent;
  }
}
