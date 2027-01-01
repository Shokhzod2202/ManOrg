import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { isSeller, TYPE_LABEL } from '../common/org-types';
import { pageArgs, pageOfSorted, toPage } from '../common/pagination';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { Prisma } from '../generated/prisma/client';
import { unitPriceAt } from '../finance/pricing';
import {
  type CustomerTermsInput,
  type BarcodeInput,
  type CreateMarketProductInput,
  type CreateTierInput,
  type DirectoryInput,
  type ListMarketProductsInput,
  type SaleInput,
  type BulkUpdateProductsInput,
  type UpdateMarketProductInput,
  type RenameInput,
  type UpdateProfileInput,
  type UpdateTierInput,
} from './catalog.schemas';
import { byReach } from './public-suppliers.service';
import { matchesSearch } from './search-text';
import { USUAL_LOOKBACK_DAYS, USUAL_MAX_ORDERS, usualQuantities } from './usual-order';
import { deliveryDays, localNow, type OrderTerms } from './order-terms';
import { priceForTier, regularPriceForTier, saleAt, tierForBuyer } from './tier-pricing';
import { promotionsFor, viewerAt } from './promotions.service';
import { storeLogo } from '../storage/logo-image';
import { CONTENT_TYPES, newKey, parseKey, sniffImage } from '../storage/storage-keys';
import { MAX_PRODUCT_IMAGE_BYTES } from '../products/products.service';
import { StorageService } from '../storage/storage.service';
import type { SellUnit } from './sell-unit';
import { barcodeForms } from './gtin';
import { freeSupplierOnlyBarcodes, linkItemsTo } from './item-link';
import { parseScaleBarcode, scaleItemBarcodes } from './scale-barcode';
import { productsNeedingCount } from './stock-ledger';
import { GeocodeService } from '../organizations/geocode';

const productInclude = {
  barcodes: { orderBy: { createdAt: 'asc' as const } },
  prices: {
    orderBy: [{ effectiveFrom: 'desc' as const }, { createdAt: 'desc' as const }],
    take: 1,
  },
  type: { select: { id: true, name: true } },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

const dateOnly = (d: string | null | undefined) =>
  d === undefined ? undefined : d === null ? null : new Date(`${d}T00:00:00Z`);

/** Seoul has no daylight saving: a day there starts at 15:00 UTC the day before. */
const SEOUL_OFFSET_MS = 9 * 3_600_000;
/** The moment a Seoul day ends (the next day's 00:00 in Seoul). */
export const endOfSeoulDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000 - SEOUL_OFFSET_MS);
/** The Seoul day a moment falls in. */
export const seoulDay = (at: Date) =>
  new Date(at.getTime() + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
/** The last sale day shown to people: the Seoul day just before the sale ends. */
export const lastSaleDay = (endsAt: Date | null) =>
  endsAt ? seoulDay(new Date(endsAt.getTime() - 1)) : null;

/**
 * Store platform M1 (docs/store/DESIGN.md section 5): products with store and distributor
 * fields, barcodes, named price tiers, the seller's customers, the organization profile and
 * directory, and a store's view of its suppliers' catalogs. Every change is audited.
 */
@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly geocode: GeocodeService,
  ) {}

  // ---------------------------------------------------------------- products

  present(p: ProductRow) {
    return {
      id: p.id,
      name: p.name,
      productCode: p.productCode,
      packQuantity: p.packQuantity === null ? null : Number(p.packQuantity),
      packUnit: p.packUnit,
      caseQuantity: p.caseQuantity,
      sellUnit: p.sellUnit as SellUnit,
      halalStatus: p.halalStatus,
      halalCertNo: p.halalCertNo,
      halalCertUntil: p.halalCertUntil?.toISOString().slice(0, 10) ?? null,
      hidden: p.hidden,
      available: p.available,
      shelfLifeDays: p.shelfLifeDays,
      expiryDate: p.expiryDate?.toISOString().slice(0, 10) ?? null,
      imageKey: p.imageUrl || null,
      moreImageKeys: p.moreImageKeys,
      type: p.type,
      anchorPrice: p.prices[0]?.unitPrice ?? null,
      barcodes: p.barcodes.map((b) => ({
        id: b.id,
        barcode: b.barcode,
        unitsPerScan: b.unitsPerScan,
      })),
      version: p.version,
    };
  }

  /**
   * A product as the seller's screens show it: `present` plus a link to its picture and the sale
   * in force now (decided 2026-12-08).
   */
  private async view(tx: Tx, p: ProductRow) {
    const sale = await saleAt(tx, p.id, new Date());
    return {
      ...this.present(p),
      imageUrl: p.imageUrl ? await this.storage.signedUrl(p.imageUrl) : null,
      moreImageUrls: await this.moreImageUrls(p.moreImageKeys),
      sale: sale ? { salePrice: sale.price, until: lastSaleDay(sale.endsAt) } : null,
    };
  }

  /** Stores a product picture and returns the key to send with the product (decided 2026-12-08). */
  async uploadImage(org: OrgContext, file: Express.Multer.File | undefined) {
    if (!file) throw Errors.validation({ file: ['Attach a picture.'] });
    if (file.size > MAX_PRODUCT_IMAGE_BYTES)
      throw Errors.validation({ file: ['Use a picture of at most 5 MB.'] });
    const ext = sniffImage(file.buffer);
    if (!ext) throw Errors.validation({ file: ['Use a JPEG, PNG or WebP picture.'] });
    const key = newKey(org.organizationId, 'product', ext);
    await this.storage.storeProductPhoto(key, file.buffer, CONTENT_TYPES[ext]);
    return {
      imageKey: key,
      imageUrl: await this.storage.signedUrl(key),
      thumbnailUrl: await this.storage.productThumbUrl(key),
    };
  }

  /** Links to a product's other pictures (decided 2026-12-10). */
  moreImageUrls(keys: string[]): Promise<string[]> {
    return Promise.all(keys.map((k) => this.storage.signedUrl(k)));
  }

  private async assertImages(org: OrgContext, keys: string[]) {
    for (const k of keys) await this.assertImage(org, k);
  }

  /** The picture must be one uploaded for this organization's products (POST /product-images). */
  private async assertImage(org: OrgContext, key: string) {
    const parsed = parseKey(key);
    if (
      !parsed ||
      parsed.organizationId !== org.organizationId ||
      parsed.kind !== 'product' ||
      !(await this.storage.exists(key))
    ) {
      throw Errors.validation({ imageKey: ['Upload the picture first and send its imageKey.'] });
    }
  }

  private async find(tx: Tx, org: OrgContext, id: string) {
    const row = await tx.product.findFirst({
      where: { id, organizationId: org.organizationId, deletedAt: null },
      include: productInclude,
    });
    if (!row) throw Errors.notFound('Product');
    return row;
  }

  private async assertCodeFree(tx: Tx, org: OrgContext, code: string, exceptId?: string) {
    const taken = await tx.product.findFirst({
      where: {
        organizationId: org.organizationId,
        productCode: code,
        deletedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (taken)
      throw Errors.conflict('PRODUCT_CODE_TAKEN', 'Another product already uses this code.');
  }

  private async assertBarcodeFree(tx: Tx, user: AuthUser, org: OrgContext, barcode: string) {
    await freeSupplierOnlyBarcodes(tx, this.audit, actorFor(user), org.organizationId, [barcode]);
    const taken = await tx.productBarcode.findFirst({
      where: { organizationId: org.organizationId, barcode },
      select: { id: true },
    });
    if (taken) throw Errors.conflict('BARCODE_TAKEN', 'Another product already has this barcode.');
  }

  /** Decided 2026-12-30 (owner, issue 209): suppliers' items with its barcode are linked to it. */
  private async linkItems(tx: Tx, user: AuthUser, org: OrgContext, productId: string) {
    if (org.organizationType === 'contractor')
      await linkItemsTo(tx, this.audit, actorFor(user), org.organizationId, productId);
  }

  /**
   * Decided 2026-12-08 (owner): the list pages through every product (the screen loads the next
   * page as you scroll), takes filters, and says how many products match in all.
   */
  listProducts(user: AuthUser, org: OrgContext, input: ListMarketProductsInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const now = new Date();
      const where: Prisma.ProductWhereInput = {
        organizationId: org.organizationId,
        deletedAt: null,
        ...(input.include_hidden ? {} : { hidden: false }),
        ...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
        ...(input.available !== undefined ? { available: input.available } : {}),
        ...(input.halal ? { halalStatus: input.halal } : {}),
        ...(input.category ? { typeId: input.category === 'none' ? null : input.category } : {}),
        // Decided 2026-12-10 (owner): a code also matches a product's barcode, so pictures named
        // with a barcode (for products that have no product code) find their product too.
        ...(input.codes
          ? {
              AND: [
                {
                  OR: [
                    { productCode: { in: input.codes } },
                    { barcodes: { some: { barcode: { in: input.codes } } } },
                  ],
                },
              ],
            }
          : {}),
        ...(input.has_barcode !== undefined
          ? { barcodes: input.has_barcode ? { some: {} } : { none: {} } }
          : {}),
        ...(input.on_sale !== undefined
          ? {
              sales: {
                [input.on_sale ? 'some' : 'none']: {
                  startsAt: { lte: now },
                  OR: [{ endsAt: null }, { endsAt: { gt: now } }],
                },
              },
            }
          : {}),
      };
      // Decided 2026-12-10: forgiving search (search-text.ts): apostrophe kind, spaces and word
      // order do not matter. Matched here, then paged by id.
      if (input.q) {
        const q = input.q;
        const all = await tx.product.findMany({
          where,
          select: {
            id: true,
            name: true,
            productCode: true,
            barcodes: { select: { barcode: true } },
          },
        });
        where.id = {
          in: all
            .filter(
              (p) =>
                p.barcodes.some((b) => b.barcode === q) ||
                matchesSearch(q, [p.name, p.productCode]),
            )
            .map((p) => p.id),
        };
      }
      const [rows, total] = await Promise.all([
        tx.product.findMany({
          where,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          include: productInclude,
          ...pageArgs(input),
        }),
        tx.product.count({ where }),
      ]);
      const page = toPage(rows, input, (r) => r);
      return {
        items: await Promise.all(page.items.map((r) => this.view(tx, r))),
        nextCursor: page.nextCursor,
        total,
      };
    });
  }

  /**
   * Decided 2026-12-08 (owner): product categories (stored as product types; one per product),
   * with how many products are in each and how many have none. Made and renamed through
   * /product-types.
   */
  listCategories(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const [types, counts, total, noBarcode] = await Promise.all([
        tx.productType.findMany({
          where: { organizationId: org.organizationId },
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        }),
        tx.product.groupBy({
          by: ['typeId'],
          where: { organizationId: org.organizationId, deletedAt: null },
          _count: { _all: true },
        }),
        tx.product.count({ where: { organizationId: org.organizationId, deletedAt: null } }),
        // Decided 2026-12-09 (owner): stores match deliveries by barcode, so missing ones are flagged.
        tx.product.count({
          where: { organizationId: org.organizationId, deletedAt: null, barcodes: { none: {} } },
        }),
      ]);
      const n = new Map(counts.map((c) => [c.typeId, c._count._all]));
      return {
        items: types.map((t) => ({ ...t, productCount: n.get(t.id) ?? 0 })),
        uncategorized: n.get(null) ?? 0,
        total,
        noBarcode,
      };
    });
  }

  /** A new category (a product type); the same name, in any case, returns the existing one. */
  createCategory(user: AuthUser, org: OrgContext, name: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const existing = await tx.productType.findFirst({
        where: { organizationId: org.organizationId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true, name: true },
      });
      if (existing) return { ...existing, productCount: await this.countIn(tx, existing.id) };
      const created = await tx.productType.create({
        data: { organizationId: org.organizationId, name },
        select: { id: true, name: true },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product_type.create',
        entity: 'product_type',
        entityId: created.id,
        after: created,
      });
      return { ...created, productCount: 0 };
    });
  }

  renameCategory(user: AuthUser, org: OrgContext, id: string, name: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.productType.findFirst({
        where: { id, organizationId: org.organizationId },
        select: { id: true, name: true },
      });
      if (!before) throw Errors.notFound('Category');
      const clash = await tx.productType.findFirst({
        where: {
          organizationId: org.organizationId,
          name: { equals: name, mode: 'insensitive' },
          NOT: { id },
        },
      });
      if (clash) throw Errors.conflict('TYPE_EXISTS', 'Another category has this name.');
      const after = await tx.productType.update({
        where: { id },
        data: { name },
        select: { id: true, name: true },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product_type.rename',
        entity: 'product_type',
        entityId: id,
        before,
        after,
      });
      return { ...after, productCount: await this.countIn(tx, id) };
    });
  }

  private countIn(tx: Tx, typeId: string) {
    return tx.product.count({ where: { typeId, deletedAt: null } });
  }

  getProduct(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.view(tx, await this.find(tx, org, id)),
    );
  }

  createProduct(user: AuthUser, org: OrgContext, input: CreateMarketProductInput) {
    return this.db.run(dbContext(user, org), (tx) => this.createIn(tx, user, org, input));
  }

  /** The same inside another change, such as a product added from a shared list (issue 167). */
  async createIn(tx: Tx, user: AuthUser, org: OrgContext, input: CreateMarketProductInput) {
    if (input.productCode) await this.assertCodeFree(tx, org, input.productCode);
    const codes = new Set<string>();
    for (const b of input.barcodes) {
      if (codes.has(b.barcode))
        throw Errors.validation({ barcodes: ['The same barcode is listed twice.'] });
      codes.add(b.barcode);
      await this.assertBarcodeFree(tx, user, org, b.barcode);
    }
    if (input.typeId) await this.assertType(tx, org, input.typeId);
    if (input.imageKey) await this.assertImage(org, input.imageKey);
    await this.assertImages(org, input.moreImageKeys);
    const created = await tx.product.create({
      data: {
        organizationId: org.organizationId,
        name: input.name,
        productCode: input.productCode ?? null,
        packQuantity: input.packQuantity ?? null,
        packUnit: input.packUnit ?? null,
        caseQuantity: input.caseQuantity ?? null,
        sellUnit: input.sellUnit,
        halalStatus: input.halalStatus,
        halalCertNo: input.halalCertNo ?? null,
        halalCertUntil: dateOnly(input.halalCertUntil) ?? null,
        hidden: input.hidden,
        available: input.available,
        shelfLifeDays: input.shelfLifeDays ?? null,
        expiryDate: dateOnly(input.expiryDate) ?? null,
        imageUrl: input.imageKey ?? '',
        moreImageKeys: input.moreImageKeys,
        typeId: input.typeId ?? null,
      },
    });
    if (input.barcodes.length) {
      await tx.productBarcode.createMany({
        data: input.barcodes.map((b) => ({
          organizationId: org.organizationId,
          productId: created.id,
          barcode: b.barcode,
          unitsPerScan: b.unitsPerScan,
        })),
      });
      await this.linkItems(tx, user, org, created.id);
    }
    if (input.anchorPrice !== undefined) {
      await tx.productPrice.create({
        data: {
          organizationId: org.organizationId,
          productId: created.id,
          unitPrice: input.anchorPrice,
          createdById: user.userId,
        },
      });
    }
    const row = await this.find(tx, org, created.id);
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'product.create',
      entity: 'product',
      entityId: row.id,
      after: this.present(row),
    });
    return this.view(tx, row);
  }

  private async assertType(tx: Tx, org: OrgContext, typeId: string) {
    const t = await tx.productType.findFirst({
      where: { id: typeId, organizationId: org.organizationId },
      select: { id: true },
    });
    if (!t) throw Errors.validation({ typeId: ['Unknown product type.'] });
  }

  updateProduct(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: UpdateMarketProductInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      if (input.productCode) await this.assertCodeFree(tx, org, input.productCode, id);
      if (input.typeId) await this.assertType(tx, org, input.typeId);
      if (input.imageKey) await this.assertImage(org, input.imageKey);
      if (input.moreImageKeys) await this.assertImages(org, input.moreImageKeys);
      if (input.barcode !== undefined)
        await this.setOnlyBarcode(tx, user, org, before, input.barcode);
      const result = await tx.product.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.productCode !== undefined ? { productCode: input.productCode } : {}),
          ...(input.packQuantity !== undefined ? { packQuantity: input.packQuantity } : {}),
          ...(input.packUnit !== undefined ? { packUnit: input.packUnit } : {}),
          ...(input.caseQuantity !== undefined ? { caseQuantity: input.caseQuantity } : {}),
          ...(input.sellUnit !== undefined ? { sellUnit: input.sellUnit } : {}),
          ...(input.halalStatus !== undefined ? { halalStatus: input.halalStatus } : {}),
          ...(input.halalCertNo !== undefined ? { halalCertNo: input.halalCertNo } : {}),
          ...(input.halalCertUntil !== undefined
            ? { halalCertUntil: dateOnly(input.halalCertUntil) }
            : {}),
          ...(input.hidden !== undefined ? { hidden: input.hidden } : {}),
          ...(input.available !== undefined ? { available: input.available } : {}),
          ...(input.shelfLifeDays !== undefined ? { shelfLifeDays: input.shelfLifeDays } : {}),
          ...(input.expiryDate !== undefined ? { expiryDate: dateOnly(input.expiryDate) } : {}),
          ...(input.imageKey !== undefined ? { imageUrl: input.imageKey ?? '' } : {}),
          ...(input.moreImageKeys !== undefined ? { moreImageKeys: input.moreImageKeys } : {}),
          ...(input.typeId !== undefined ? { typeId: input.typeId } : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await this.find(tx, org, id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product.update',
        entity: 'product',
        entityId: id,
        before: this.present(before),
        after: this.present(after),
      });
      return this.view(tx, after);
    });
  }

  /**
   * Decided 2026-12-16 (owner): one change for many products, from the Products list's select
   * mode. Every product must be this organization's (else 404 and nothing changes). Products that
   * already have the values are left alone; each changed one gets its own audit row.
   */
  bulkUpdateProducts(user: AuthUser, org: OrgContext, input: BulkUpdateProductsInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const { changes } = input;
      if (changes.typeId) await this.assertType(tx, org, changes.typeId);
      const found = await tx.product.findMany({
        where: { id: { in: input.ids }, organizationId: org.organizationId },
        select: { id: true, halalStatus: true, typeId: true, available: true, hidden: true },
      });
      if (found.length !== input.ids.length) throw Errors.notFound('Product');
      const keys = Object.keys(changes) as (keyof typeof changes)[];
      let updated = 0;
      for (const p of found) {
        const differs = keys.filter((k) => p[k] !== changes[k]);
        if (differs.length === 0) continue;
        await tx.product.updateMany({
          where: { id: p.id, organizationId: org.organizationId },
          data: { ...changes, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'product.bulk_update',
          entity: 'product',
          entityId: p.id,
          before: Object.fromEntries(differs.map((k) => [k, p[k]])),
          after: Object.fromEntries(differs.map((k) => [k, changes[k]])),
        });
        updated += 1;
      }
      return { selected: found.length, updated, unchanged: found.length - updated };
    });
  }

  /**
   * Decided 2026-12-10 (owner): one barcode per product, set in the edit form. The product's
   * barcodes become just this one (null: none); another product's barcode is refused. The change
   * shows in the product.update audit row (barcodes before and after).
   */
  private async setOnlyBarcode(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    product: { id: string; barcodes: { id: string; barcode: string }[] },
    barcode: string | null,
  ) {
    const keep = product.barcodes.find((b) => b.barcode === barcode);
    if (barcode && !keep) await this.assertBarcodeFree(tx, user, org, barcode);
    await tx.productBarcode.deleteMany({
      where: {
        organizationId: org.organizationId,
        productId: product.id,
        ...(keep ? { id: { not: keep.id } } : {}),
      },
    });
    if (barcode && !keep)
      await tx.productBarcode.create({
        data: { organizationId: org.organizationId, productId: product.id, barcode },
      });
    if (barcode && !keep) await this.linkItems(tx, user, org, product.id);
  }

  setAnchorPrice(user: AuthUser, org: OrgContext, id: string, unitPrice: number) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      await tx.productPrice.create({
        data: {
          organizationId: org.organizationId,
          productId: id,
          unitPrice,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product.price',
        entity: 'product',
        entityId: id,
        before: { unitPrice: before.prices[0]?.unitPrice ?? null },
        after: { unitPrice },
      });
      return this.view(tx, await this.find(tx, org, id));
    });
  }

  /**
   * Decided 2026-12-08 (owner): puts a product on sale, replacing a sale in force. The sale price
   * must be below the product's price, so the "was" price shown next to it is real.
   */
  setSale(user: AuthUser, org: OrgContext, id: string, input: SaleInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const product = await this.find(tx, org, id);
      const anchor = product.prices[0]?.unitPrice ?? null;
      if (anchor === null)
        throw Errors.validation({ salePrice: ["Set the product's price before a sale price."] });
      if (input.salePrice >= anchor)
        throw Errors.validation({
          salePrice: [`A sale price is below the price (₩${anchor.toLocaleString('ko-KR')}).`],
        });
      const now = new Date();
      if (input.until !== null && input.until < seoulDay(now))
        throw Errors.validation({ until: ['The last sale day cannot be in the past.'] });
      const before = await saleAt(tx, id, now);
      await tx.productSale.updateMany({
        where: { productId: id, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        data: { endsAt: now },
      });
      const endsAt = input.until === null ? null : endOfSeoulDay(input.until);
      await tx.productSale.create({
        data: {
          organizationId: org.organizationId,
          productId: id,
          salePrice: input.salePrice,
          startsAt: now,
          endsAt,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product.sale',
        entity: 'product',
        entityId: id,
        before: before ? { salePrice: before.price, until: lastSaleDay(before.endsAt) } : null,
        after: { salePrice: input.salePrice, until: input.until, price: anchor },
      });
      return this.view(tx, await this.find(tx, org, id));
    });
  }

  /** Ends the sale in force now; the row stays, with its end time (decided 2026-12-08). */
  endSale(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.find(tx, org, id);
      const now = new Date();
      const before = await saleAt(tx, id, now);
      if (!before) throw Errors.conflict('NO_SALE', 'This product is not on sale.');
      await tx.productSale.updateMany({
        where: { productId: id, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        data: { endsAt: now },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product.sale.end',
        entity: 'product',
        entityId: id,
        before: { salePrice: before.price, until: lastSaleDay(before.endsAt) },
        after: null,
      });
      return this.view(tx, await this.find(tx, org, id));
    });
  }

  /**
   * Decided 2026-12-29 (owner): a store takes a product it no longer sells out of its stock lists
   * (to order, running out, out, needs count), and turns it on again later. Nothing else about it
   * changes: its stock, price and history stay, and it can still be scanned. Asking for what it
   * already is changes nothing. Not the version either, so an open edit form still saves.
   */
  setSelling(user: AuthUser, org: OrgContext, id: string, selling: boolean) {
    if (org.organizationType !== 'contractor')
      throw Errors.forbidden('Only a store stops selling a product.');
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = (await this.find(tx, org, id)).sellingStoppedAt;
      if (selling !== (before === null)) {
        const sellingStoppedAt = selling ? null : new Date();
        await tx.product.update({ where: { id }, data: { sellingStoppedAt } });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: selling ? 'product.selling.start' : 'product.selling.stop',
          entity: 'product',
          entityId: id,
          before: { sellingStoppedAt: before },
          after: { sellingStoppedAt },
        });
      }
      return { productId: id, selling };
    });
  }

  addBarcode(user: AuthUser, org: OrgContext, id: string, input: BarcodeInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.find(tx, org, id);
      await this.assertBarcodeFree(tx, user, org, input.barcode);
      const row = await tx.productBarcode.create({
        data: {
          organizationId: org.organizationId,
          productId: id,
          barcode: input.barcode,
          unitsPerScan: input.unitsPerScan,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product.barcode.add',
        entity: 'product',
        entityId: id,
        after: { barcode: row.barcode, unitsPerScan: row.unitsPerScan },
      });
      await this.linkItems(tx, user, org, id);
      return this.view(tx, await this.find(tx, org, id));
    });
  }

  removeBarcode(user: AuthUser, org: OrgContext, id: string, barcodeId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const row = await tx.productBarcode.findFirst({
        where: { id: barcodeId, productId: id, organizationId: org.organizationId },
      });
      if (!row) throw Errors.notFound('Barcode');
      await tx.productBarcode.delete({ where: { id: row.id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product.barcode.remove',
        entity: 'product',
        entityId: id,
        before: { barcode: row.barcode, unitsPerScan: row.unitsPerScan },
      });
      return this.view(tx, await this.find(tx, org, id));
    });
  }

  /** Scanning: which of this organization's products carries the barcode. */
  lookupBarcode(user: AuthUser, org: OrgContext, code: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const find = (barcodes: string[]) =>
        tx.productBarcode.findFirst({
          where: { organizationId: org.organizationId, barcode: { in: barcodes } },
          orderBy: { barcode: 'desc' },
          select: { productId: true, unitsPerScan: true },
        });
      // A scale label (decided 2026-12-09) is found by its item code; one label is one pack.
      const scale = parseScaleBarcode(code);
      // Decided 2026-12-17 (owner): as in HayPay (2026-12-12), a shop barcode is also found under
      // its other written forms (UPC-A with or without a 0 in front, UPC-E), because the phone
      // reports either form. The form as read wins when both are saved.
      const others = barcodeForms(code).filter((f) => f !== code);
      const exact = (await find([code])) ?? (others.length ? await find(others) : null);
      const hit = exact ?? (scale ? await find(scaleItemBarcodes(code)) : null);
      if (!hit) throw Errors.notFound('Barcode');
      const product = await this.find(tx, org, hit.productId);
      const needs = await productsNeedingCount(tx, org.organizationId, product.id);
      return {
        unitsPerScan: exact ? hit.unitsPerScan : 1,
        product: this.present(product),
        scale: exact ? null : scale,
        needsCount: needs.has(product.id),
      };
    });
  }

  // ---------------------------------------------------------------- tiers

  private assertSeller(org: OrgContext) {
    if (!isSeller(org.organizationType))
      throw Errors.forbidden('Only a distributor or a producer sets price tiers.');
  }

  private presentTier(t: {
    id: string;
    name: string;
    discountPercent: Prisma.Decimal;
    sortOrder: number;
    deletedAt: Date | null;
    version: number;
  }) {
    return {
      id: t.id,
      name: t.name,
      discountPercent: Number(t.discountPercent),
      sortOrder: t.sortOrder,
      archived: t.deletedAt !== null,
      version: t.version,
    };
  }

  listTiers(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.priceTier.findMany({
        where: { organizationId: org.organizationId },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return { items: rows.map((t) => this.presentTier(t)), nextCursor: null };
    });
  }

  createTier(user: AuthUser, org: OrgContext, input: CreateTierInput) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const clash = await tx.priceTier.findFirst({
        where: {
          organizationId: org.organizationId,
          deletedAt: null,
          name: { equals: input.name, mode: 'insensitive' },
        },
      });
      if (clash) throw Errors.conflict('TIER_NAME_TAKEN', 'A tier with this name already exists.');
      const t = await tx.priceTier.create({
        data: {
          organizationId: org.organizationId,
          name: input.name,
          discountPercent: input.discountPercent,
          sortOrder: input.sortOrder,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'price_tier.create',
        entity: 'price_tier',
        entityId: t.id,
        after: this.presentTier(t),
      });
      return this.presentTier(t);
    });
  }

  updateTier(user: AuthUser, org: OrgContext, id: string, version: number, input: UpdateTierInput) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.priceTier.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Price tier');
      const result = await tx.priceTier.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.discountPercent !== undefined
            ? { discountPercent: input.discountPercent }
            : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          ...(input.archived !== undefined
            ? { deletedAt: input.archived ? (before.deletedAt ?? new Date()) : null }
            : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await tx.priceTier.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'price_tier.update',
        entity: 'price_tier',
        entityId: id,
        before: this.presentTier(before),
        after: this.presentTier(after),
      });
      return this.presentTier(after);
    });
  }

  setTierPrice(
    user: AuthUser,
    org: OrgContext,
    productId: string,
    tierId: string,
    unitPrice: number | null,
  ) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.find(tx, org, productId);
      const tier = await tx.priceTier.findFirst({
        where: { id: tierId, organizationId: org.organizationId },
      });
      if (!tier) throw Errors.notFound('Price tier');
      const row = await tx.productTierPrice.create({
        data: {
          organizationId: org.organizationId,
          productId,
          tierId,
          unitPrice,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'product.tier_price',
        entity: 'product',
        entityId: productId,
        after: { tierId, unitPrice, effectiveFrom: row.effectiveFrom },
      });
      return this.tierPrices(tx, org, productId);
    });
  }

  /** For each live tier: the price a buyer on it pays now, and whether it is a fixed price. */
  private async tierPrices(tx: Tx, org: OrgContext, productId: string) {
    const now = new Date();
    const [tiers, anchor] = await Promise.all([
      tx.priceTier.findMany({
        where: { organizationId: org.organizationId, deletedAt: null },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      unitPriceAt(tx, productId, now),
    ]);
    const items = [];
    for (const t of tiers) {
      const ref = { id: t.id, discountPercent: Number(t.discountPercent) };
      const fixed = await tx.productTierPrice.findFirst({
        where: { tierId: t.id, productId, effectiveFrom: { lte: now } },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        select: { unitPrice: true },
      });
      items.push({
        tierId: t.id,
        name: t.name,
        discountPercent: ref.discountPercent,
        fixedPrice: fixed?.unitPrice ?? null,
        unitPrice: await priceForTier(tx, ref, productId, anchor, now),
      });
    }
    return { anchorPrice: anchor, items };
  }

  getTierPrices(user: AuthUser, org: OrgContext, productId: string) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.find(tx, org, productId);
      return this.tierPrices(tx, org, productId);
    });
  }

  // ---------------------------------------------------------------- customers

  /** Decided 2026-12-06: the delivery days, cut-off and minimum a seller set for one buyer. */
  private presentTerms(
    l: {
      deliveryWeekdays: number[];
      cutoffDaysBefore: number;
      cutoffTime: string | null;
      minOrderValue: number | null;
    },
    sellerCutoff: string,
  ) {
    return {
      deliveryWeekdays: l.deliveryWeekdays,
      cutoffDaysBefore: l.cutoffDaysBefore,
      cutoffTime: l.cutoffTime ?? sellerCutoff,
      minOrderValue: l.minOrderValue,
    };
  }

  listCustomers(user: AuthUser, org: OrgContext) {
    this.assertSeller(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const seller = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { orderCutoffTime: true },
      });
      const links = await tx.contractorLink.findMany({
        where: { organizationId: org.organizationId, status: { in: ['pending', 'approved'] } },
        orderBy: { createdAt: 'asc' },
        include: {
          contractor: { select: { id: true, name: true, type: true } },
          priceTier: { select: { id: true, name: true, discountPercent: true } },
        },
      });
      return {
        items: links.map((l) => ({
          linkId: l.id,
          status: l.status,
          organization: { ...l.contractor, typeLabel: TYPE_LABEL[l.contractor.type] },
          tier: l.priceTier
            ? { ...l.priceTier, discountPercent: Number(l.priceTier.discountPercent) }
            : null,
          terms: this.presentTerms(l, seller.orderCutoffTime),
          /** Decided 2026-12-07: the store approves each delivery; off, it is confirmed at once. */
          storeApproval: l.storeApproval,
          version: l.version,
        })),
        nextCursor: null,
      };
    });
  }

  setCustomerTier(user: AuthUser, org: OrgContext, linkId: string, tierId: string | null) {
    this.assertSeller(org);
    return this.db
      .run(dbContext(user, org), async (tx) => {
        const link = await tx.contractorLink.findFirst({
          where: { id: linkId, organizationId: org.organizationId },
        });
        if (!link) throw Errors.notFound('Customer');
        if (tierId) {
          const tier = await tx.priceTier.findFirst({
            where: { id: tierId, organizationId: org.organizationId, deletedAt: null },
          });
          if (!tier) throw Errors.validation({ tierId: ['Unknown or archived tier.'] });
        }
        await tx.contractorLink.update({
          where: { id: linkId },
          data: { priceTierId: tierId, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'contractor_link.tier',
          entity: 'contractor_link',
          entityId: linkId,
          before: { priceTierId: link.priceTierId },
          after: { priceTierId: tierId },
        });
      })
      .then(() => this.listCustomers(user, org));
  }

  /**
   * Decided 2026-12-06: when accepting a store (or later) the seller sets its tier, delivery
   * days, order cut-off and minimum order in one go. Audited.
   */
  setCustomerTerms(user: AuthUser, org: OrgContext, linkId: string, input: CustomerTermsInput) {
    this.assertSeller(org);
    return this.db
      .run(dbContext(user, org), async (tx) => {
        const link = await tx.contractorLink.findFirst({
          where: { id: linkId, organizationId: org.organizationId },
        });
        if (!link) throw Errors.notFound('Customer');
        if (input.tierId) {
          const tier = await tx.priceTier.findFirst({
            where: { id: input.tierId, organizationId: org.organizationId, deletedAt: null },
          });
          if (!tier) throw Errors.validation({ tierId: ['Unknown or archived tier.'] });
        }
        const data = {
          priceTierId: input.tierId,
          deliveryWeekdays: [...new Set(input.deliveryWeekdays)].sort(),
          cutoffDaysBefore: input.cutoffDaysBefore,
          cutoffTime: input.cutoffTime,
          minOrderValue: input.minOrderValue,
        };
        await tx.contractorLink.update({
          where: { id: linkId },
          data: { ...data, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'contractor_link.terms',
          entity: 'contractor_link',
          entityId: linkId,
          before: {
            priceTierId: link.priceTierId,
            deliveryWeekdays: link.deliveryWeekdays,
            cutoffDaysBefore: link.cutoffDaysBefore,
            cutoffTime: link.cutoffTime,
            minOrderValue: link.minOrderValue,
          },
          after: data,
        });
      })
      .then(() => this.listCustomers(user, org));
  }

  // ---------------------------------------------------------------- profile and directory

  private presentProfile(o: {
    id: string;
    name: string;
    type: Prisma.OrganizationGetPayload<object>['type'];
    address: string | null;
    phone: string | null;
    contactEmail: string | null;
    contactTelegram: string | null;
    description: string | null;
    directoryListed: boolean;
    businessNumber: string | null;
    representative: string | null;
    invoiceEmail: string | null;
    logoKey: string | null;
    version: number;
  }) {
    return {
      id: o.id,
      name: o.name,
      type: o.type,
      typeLabel: TYPE_LABEL[o.type],
      address: o.address,
      phone: o.phone,
      contactEmail: o.contactEmail,
      contactTelegram: o.contactTelegram,
      description: o.description,
      directoryListed: o.directoryListed,
      businessNumber: o.businessNumber,
      representative: o.representative,
      invoiceEmail: o.invoiceEmail,
      logo: o.logoKey !== null,
      version: o.version,
    };
  }

  /** The profile with a signed link to the logo; the audit row keeps only whether there is one. */
  private async profileView(o: Parameters<CatalogService['presentProfile']>[0]) {
    return {
      ...this.presentProfile(o),
      logoUrl: o.logoKey ? await this.storage.signedUrl(o.logoKey) : null,
    };
  }

  /**
   * Decided 2026-12-10 (owner): the organization's logo, a JPEG, PNG or WebP up to 5 MB checked by
   * its content. It is kept as a 256 px square copy (the original when it cannot be read), shown
   * in a round cutout. A new upload replaces the old one; the old file is kept.
   */
  async setLogo(user: AuthUser, org: OrgContext, file: Express.Multer.File | undefined) {
    const key = await storeLogo(this.storage, org.organizationId, file);
    return this.changeLogo(user, org, key);
  }

  removeLogo(user: AuthUser, org: OrgContext) {
    return this.changeLogo(user, org, null);
  }

  private changeLogo(user: AuthUser, org: OrgContext, key: string | null) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      const after = await tx.organization.update({
        where: { id: org.organizationId },
        data: { logoKey: key, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'organization.logo',
        entity: 'organization',
        entityId: org.organizationId,
        before: { logo: before.logoKey !== null },
        after: { logo: key !== null },
      });
      return this.profileView(after);
    });
  }

  getProfile(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.profileView(
        await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } }),
      ),
    );
  }

  /**
   * Decided 2026-12-16 (owner): a new business address also moves the store's place on the map
   * (workplace reminder, Start shift, HayPay). It is looked up before the transaction; when it
   * cannot be placed, the address is still saved and the place stays as it was, and Workplace
   * location says so.
   */
  async updateProfile(user: AuthUser, org: OrgContext, version: number, input: UpdateProfileInput) {
    const place = input.address ? await this.geocode.find(input.address) : null;
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      if (input.directoryListed && !isSeller(org.organizationType))
        throw Errors.validation({ directoryListed: ['Only sellers are listed in the directory.'] });
      const moved =
        place?.status === 'found' && input.address !== before.address
          ? { latitude: place.latitude, longitude: place.longitude }
          : {};
      const result = await tx.organization.updateMany({
        where: { id: org.organizationId, version },
        data: { ...input, ...moved, version: { increment: 1 } },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'organization.profile',
        entity: 'organization',
        entityId: org.organizationId,
        before: { ...this.presentProfile(before), ...placeOf(before) },
        after: { ...this.presentProfile(after), ...placeOf(after) },
      });
      return this.profileView(after);
    });
  }

  /**
   * Decided 2026-12-10 (owner, ORG-2): owners and admins rename the organization. Trading
   * partners read the name from the organization, so they see the new one at once. The old name
   * is kept in organization_name_history. A person only: the AI assistant cannot rename.
   */
  rename(user: AuthUser, org: OrgContext, version: number, input: RenameInput) {
    if (user.viaBot) throw Errors.forbidden('Only a person can rename the organization.');
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      if (before.name === input.name) return this.profileView(before);
      const result = await tx.organization.updateMany({
        where: { id: org.organizationId, version },
        data: { name: input.name, version: { increment: 1 } },
      });
      if (result.count === 0) throw Errors.versionConflict();
      await tx.organizationNameHistory.create({
        data: {
          organizationId: org.organizationId,
          oldName: before.name,
          newName: input.name,
          changedById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'organization.rename',
        entity: 'organization',
        entityId: org.organizationId,
        before: { name: before.name },
        after: { name: input.name },
      });
      return this.profileView(
        await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } }),
      );
    });
  }

  /** Earlier names, newest first, with who changed them. */
  nameHistory(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.organizationNameHistory.findMany({
        where: { organizationId: org.organizationId },
        orderBy: { changedAt: 'desc' },
        take: 50,
        include: { changedBy: { select: { name: true } } },
      });
      return {
        items: rows.map((r) => ({
          oldName: r.oldName,
          newName: r.newName,
          changedBy: r.changedBy.name,
          changedAt: r.changedAt,
        })),
      };
    });
  }

  /**
   * Distributors that chose to be listed; any signed-in person can browse them. Decided 2026-12-29
   * (owner): the ones with the most products first, then the ones most stores buy from.
   */
  directory(user: AuthUser, input: DirectoryInput) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const rows = await tx.organization.findMany({
        where: {
          type: 'distributor',
          directoryListed: true,
          deletedAt: null,
          ...(input.q ? { name: { contains: input.q, mode: 'insensitive' as const } } : {}),
        },
        select: {
          id: true,
          name: true,
          type: true,
          address: true,
          description: true,
          logoKey: true,
        },
      });
      const listed = [];
      // Products and links are the distributor's own rows, so they are counted inside it (RLS), one
      // at a time. Only the two numbers leave it.
      for (const { logoKey, ...r } of rows) {
        await switchOrganization(tx, r.id);
        const itemCount = await tx.product.count({
          where: { organizationId: r.id, deletedAt: null, hidden: false },
        });
        const storeCount = await tx.contractorLink.count({
          where: { organizationId: r.id, status: 'approved' },
        });
        listed.push({ ...r, logoKey, itemCount, storeCount });
      }
      const page = pageOfSorted(listed.sort(byReach), input);
      const items = [];
      for (const { logoKey, ...r } of page.items)
        items.push({
          ...r,
          typeLabel: TYPE_LABEL[r.type],
          logoUrl: logoKey ? await this.storage.signedUrl(logoKey) : null,
        });
      return { items, nextCursor: page.nextCursor };
    });
  }

  // ---------------------------------------------------------------- a store's suppliers

  listSuppliers(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const links = await tx.contractorLink.findMany({
        where: { contractorOrgId: org.organizationId, status: { in: ['pending', 'approved'] } },
        orderBy: { createdAt: 'asc' },
        include: {
          bakery: {
            select: {
              id: true,
              name: true,
              type: true,
              phone: true,
              address: true,
              timezone: true,
              orderCutoffTime: true,
              logoKey: true,
            },
          },
        },
      });
      // Decided 2026-12-13 (owner, #53): each supplier's Auto Stock In switch (the store's own rows,
      // read before switching into the sellers' organizations below). No row means off.
      const autoStockIn = new Set(
        (
          await tx.storeSupplierAutoStockIn.findMany({
            where: { organizationId: org.organizationId, autoStockIn: true },
            select: { supplierOrgId: true },
          })
        ).map((r) => r.supplierOrgId),
      );
      // A tier belongs to the seller, so it is read inside the seller's organization (RLS).
      const tiers = new Map<string, { name: string; discountPercent: number }>();
      for (const l of links) {
        if (l.status !== 'approved' || !l.priceTierId) continue;
        await switchOrganization(tx, l.organizationId);
        const t = await tx.priceTier.findFirst({
          where: { id: l.priceTierId, organizationId: l.organizationId },
          select: { name: true, discountPercent: true },
        });
        if (t) tiers.set(l.id, { name: t.name, discountPercent: Number(t.discountPercent) });
      }
      const logos = new Map<string, string>();
      for (const l of links)
        if (l.bakery.logoKey) logos.set(l.id, await this.storage.signedUrl(l.bakery.logoKey));
      return {
        items: links.map((l) => {
          const { timezone, orderCutoffTime, logoKey: _logo, ...organization } = l.bakery;
          const terms = this.presentTerms(l, orderCutoffTime);
          const { today, now } = localNow(timezone);
          return {
            linkId: l.id,
            status: l.status,
            organization: {
              ...organization,
              typeLabel: TYPE_LABEL[l.bakery.type],
              // Decided 2026-12-10 (owner): shown in a round cutout in the Suppliers list.
              logoUrl: logos.get(l.id) ?? null,
            },
            // Decided 2026-12-06: the store sees its tier, delivery days and cut-offs.
            tier: tiers.get(l.id) ?? null,
            terms,
            nextDeliveryDays:
              l.status === 'approved' && l.bakery.type === 'distributor'
                ? deliveryDays(terms as OrderTerms, today, now, 21)
                : [],
            autoStockIn: autoStockIn.has(l.organizationId),
          };
        }),
        nextCursor: null,
      };
    });
  }

  /**
   * Decided 2026-12-10 (owner): what this store usually orders from this supplier, as a guess for
   * the order form (see usual-order.ts). Only the store's own orders to this supplier are read.
   */
  usualOrder(user: AuthUser, org: OrgContext, supplierId: string, date: string) {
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
      // Orders are the supplier's rows; read them as the supplier, limited to this store's own.
      await switchOrganization(tx, supplierId);
      const from = new Date(`${date}T00:00:00Z`);
      from.setUTCDate(from.getUTCDate() - USUAL_LOOKBACK_DAYS);
      const orders = await tx.order.findMany({
        where: {
          organizationId: supplierId,
          contractorOrgId: org.organizationId,
          status: 'placed',
          deliveryDate: { gte: from, lt: new Date(`${date}T00:00:00Z`) },
        },
        orderBy: { deliveryDate: 'desc' },
        take: USUAL_MAX_ORDERS,
        select: { deliveryDate: true, lines: { select: { productId: true, quantity: true } } },
      });
      const guess = usualQuantities(
        orders.map((o) => ({
          deliveryDate: o.deliveryDate.toISOString().slice(0, 10),
          lines: o.lines,
        })),
        date,
      );
      // Only products the store can still order now.
      const open = new Set(
        (
          await tx.product.findMany({
            where: {
              organizationId: supplierId,
              id: { in: guess.items.map((i) => i.productId) },
              deletedAt: null,
              hidden: false,
            },
            select: { id: true },
          })
        ).map((p) => p.id),
      );
      return { ...guess, date, items: guess.items.filter((i) => open.has(i.productId)) };
    });
  }

  /** A supplier's catalog as this store sees it: visible products at the store's own price. */
  supplierCatalog(user: AuthUser, org: OrgContext, supplierId: string, q: string) {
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
      // Decided 2026-12-08 (owner): the store's starred products come first in its catalog view.
      const stars = new Set(
        (
          await tx.productStar.findMany({
            where: { organizationId: org.organizationId, starred: true },
            select: { productId: true },
          })
        ).map((r) => r.productId),
      );
      await switchOrganization(tx, supplierId);
      const tier = await tierForBuyer(tx, supplierId, org.organizationId);
      // PRM-3: promotions for this store come first; a "seen" is counted when the list opens.
      const promotions = await promotionsFor(
        tx,
        supplierId,
        await viewerAt(tx, supplierId, org.organizationId),
        !q,
      );
      const now = new Date();
      const rows = await tx.product.findMany({
        where: {
          organizationId: supplierId,
          deletedAt: null,
          hidden: false,
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' as const } },
                  { productCode: { contains: q, mode: 'insensitive' as const } },
                  { barcodes: { some: { barcode: q } } },
                ],
              }
            : {}),
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: productInclude,
      });
      const items = [];
      for (const p of rows) {
        const anchor = p.prices[0]?.unitPrice ?? null;
        const base = this.present(p);
        const sale = await saleAt(tx, p.id, now);
        items.push({
          id: base.id,
          name: base.name,
          productCode: base.productCode,
          packQuantity: base.packQuantity,
          packUnit: base.packUnit,
          caseQuantity: base.caseQuantity,
          sellUnit: base.sellUnit,
          halalStatus: base.halalStatus,
          halalCertNo: base.halalCertNo,
          halalCertUntil: base.halalCertUntil,
          expiryDate: base.expiryDate,
          type: base.type,
          available: base.available,
          barcodes: base.barcodes.map((b) => b.barcode),
          imageUrl: p.imageUrl ? await this.storage.signedUrl(p.imageUrl) : null,
          moreImageUrls: await this.moreImageUrls(p.moreImageKeys),
          anchorPrice: anchor,
          // Decided 2026-12-08: the price before the sale, shown struck through beside it.
          regularPrice: await regularPriceForTier(tx, tier, p.id, anchor, now),
          yourPrice: await priceForTier(tx, tier, p.id, anchor, now),
          sale: sale ? { salePrice: sale.price, until: lastSaleDay(sale.endsAt) } : null,
          starred: stars.has(p.id),
        });
      }
      return { items, promotions, nextCursor: null };
    });
  }
}

/** The map place, for audit rows of a profile change (it moves with the address). */
function placeOf(o: { latitude: unknown; longitude: unknown }) {
  return {
    latitude: o.latitude === null ? null : Number(o.latitude),
    longitude: o.longitude === null ? null : Number(o.longitude),
  };
}
