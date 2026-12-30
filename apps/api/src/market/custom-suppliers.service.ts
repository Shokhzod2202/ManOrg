import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { storeLogo } from '../storage/logo-image';
import { parseKey } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import { assertPieceFields, pricePerPiece } from './custom-item-units';
import { assertCategory, workingCategories } from './custom-supplier-categories.service';
import { USUAL_LOOKBACK_DAYS, USUAL_MAX_ORDERS, usualQuantities } from './usual-order';
import {
  type AddCustomItemInput,
  type CreateCustomSupplierInput,
  type MergeCustomSupplierInput,
  type UpdateCustomItemInput,
  type UpdateCustomSupplierInput,
} from './custom-suppliers.schemas';

type SupplierRow = {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  mergedIntoOrgId: string | null;
  autoStockIn: boolean;
  isPublic: boolean;
  logoKey: string | null;
  archivedAt: Date | null;
  version: number;
};

const ITEM_INCLUDE = {
  category: { select: { name: true, archivedAt: true } },
  product: {
    select: {
      name: true,
      imageUrl: true,
      productCode: true,
      caseQuantity: true,
      deletedAt: true,
      barcodes: {
        select: { barcode: true, unitsPerScan: true },
        orderBy: { createdAt: 'asc' as const },
      },
    },
  },
} as const;

type ItemRow = {
  id: string;
  productId: string;
  supplierName: string | null;
  imageKey: string | null;
  unit: string;
  unitsPerBox: number;
  price: number | null;
  piecePrice: number | null;
  alsoByPiece: boolean;
  starred: boolean;
  categoryId: string | null;
  category: { name: string; archivedAt: Date | null } | null;
  sortOrder: number;
  archivedAt: Date | null;
  version: number;
  product: {
    name: string;
    imageUrl: string;
    productCode: string | null;
    caseQuantity: number | null;
    deletedAt: Date | null;
    barcodes: { barcode: string; unitsPerScan: number }[];
  };
};

/** The item's own barcode: the one that counts one piece, or else the first one added. */
export function itemBarcode(barcodes: { barcode: string; unitsPerScan: number }[]): string | null {
  return (barcodes.find((b) => b.unitsPerScan === 1) ?? barcodes[0])?.barcode ?? null;
}

/**
 * Decided 2026-12-13 (owner): custom suppliers. A store adds a supplier that has no Haydar account
 * (e.g. a big wholesaler) and the list of its own items it buys there, each with the store's photo
 * of the supplier's product, box or piece, and an optional price. The rows are the store's own
 * (tenant RLS), so nobody else ever sees them. Admins only; every change is audited; nothing is
 * deleted (archived instead).
 */
@Injectable()
export class CustomSuppliersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** What people see: the supplier with a short-lived link to its logo. */
  private async shown(s: SupplierRow, itemCount?: number, orgNames?: Map<string, string>) {
    return {
      ...this.supplier(s, itemCount, orgNames),
      logoUrl: s.logoKey ? await this.storage.signedUrl(s.logoKey) : null,
    };
  }

  /** The supplier's own fields, as the audit log keeps them. */
  private supplier(s: SupplierRow, itemCount?: number, orgNames?: Map<string, string>) {
    return {
      id: s.id,
      name: s.name,
      phone: s.phone,
      note: s.note,
      archived: s.archivedAt !== null,
      mergedInto: s.mergedIntoOrgId
        ? { id: s.mergedIntoOrgId, name: orgNames?.get(s.mergedIntoOrgId) ?? null }
        : null,
      // Decided 2026-12-13 (owner, #53): stored and shown; its orders are still taken in by hand.
      autoStockIn: s.autoStockIn,
      // Decided 2026-12-22 (owner): other stores can find it by name and add their own copy.
      public: s.isPublic,
      ...(itemCount !== undefined ? { itemCount } : {}),
      version: s.version,
    };
  }

  /** Every item of a supplier, archived ones too, in the store's order; or just one of them. */
  itemRows(tx: Tx, org: OrgContext, supplierId: string, id?: string): Promise<ItemRow[]> {
    return tx.customSupplierItem.findMany({
      where: { organizationId: org.organizationId, supplierId, id },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: ITEM_INCLUDE,
    });
  }

  async showItem(i: ItemRow) {
    const key = i.imageKey || i.product.imageUrl || null;
    return {
      id: i.id,
      productId: i.productId,
      name: i.product.name,
      // Decided 2026-12-29 (issue 164): what the supplier calls it; orders carry this name.
      supplierName: i.supplierName,
      // Decided 2026-12-29 (issue 166): null is Other; an item of a removed category is there too.
      categoryId: i.category && !i.category.archivedAt ? i.categoryId : null,
      productCode: i.product.productCode,
      barcode: itemBarcode(i.product.barcodes),
      imageKey: i.imageKey,
      imageUrl: key ? await this.storage.signedUrl(key) : null,
      // Decided 2026-12-29 (issue 165): lists show the small copy; null when there is none yet.
      thumbnailUrl: key ? await this.storage.productThumbUrl(key) : null,
      unit: i.unit as 'box' | 'piece',
      unitsPerBox: i.unitsPerBox,
      price: i.price,
      // Decided 2026-12-29 (issue 163): both prices show, and some are ordered either way.
      piecePrice: i.piecePrice,
      pricePerPiece: pricePerPiece(i),
      alsoByPiece: i.alsoByPiece,
      starred: i.starred,
      archived: i.archivedAt !== null || i.product.deletedAt !== null,
      version: i.version,
    };
  }

  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.customSupplier.findMany({
        where: { organizationId: org.organizationId },
        orderBy: { name: 'asc' },
        include: {
          _count: { select: { items: { where: { archivedAt: null } } } },
        },
      });
      // Working suppliers first, then archived ones.
      const sorted = [...rows].sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt));
      const names = await this.orgNames(tx, rows);
      return {
        items: await Promise.all(sorted.map((r) => this.shown(r, r._count.items, names))),
      };
    });
  }

  create(user: AuthUser, org: OrgContext, input: CreateCustomSupplierInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertNameFree(tx, org, input.name);
      const s = await tx.customSupplier.create({
        data: {
          organizationId: org.organizationId,
          name: input.name,
          phone: input.phone ?? null,
          note: input.note ?? null,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier.create',
        entity: 'custom_supplier',
        entityId: s.id,
        after: this.supplier(s),
      });
      return this.shown(s, 0);
    });
  }

  async get(user: AuthUser, org: OrgContext, id: string) {
    const { supplier, items, categories } = await this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.find(tx, org, id);
      const items = await this.itemRows(tx, org, id);
      const count = items.filter((i) => !i.archivedAt && !i.product.deletedAt).length;
      const categories = await workingCategories(tx, org, id);
      return {
        supplier: await this.shown(s, count, await this.orgNames(tx, [s])),
        items,
        categories,
      };
    });
    // Picture links ask the file storage, hundreds of times on a long list: not while a
    // transaction is open (issue 165).
    return {
      ...supplier,
      categories,
      items: await Promise.all(items.map((i) => this.showItem(i))),
    };
  }

  update(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: UpdateCustomSupplierInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      const name = input.name ?? before.name;
      const renamed = name.toLowerCase() !== before.name.toLowerCase();
      const restored = input.archived === false && before.archivedAt !== null;
      // A name stays free while the supplier is archived, so check it again when it comes back.
      if ((renamed && !before.archivedAt) || restored) await this.assertNameFree(tx, org, name);
      const result = await tx.customSupplier.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.autoStockIn !== undefined ? { autoStockIn: input.autoStockIn } : {}),
          ...(input.public !== undefined
            ? {
                isPublic: input.public,
                publicAt: input.public ? (before.publicAt ?? new Date()) : null,
              }
            : {}),
          ...(input.archived !== undefined
            ? { archivedAt: input.archived ? (before.archivedAt ?? new Date()) : null }
            : {}),
          // Bringing a merged supplier back undoes the merge: the store orders here again.
          ...(restored ? { mergedIntoOrgId: null } : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await this.find(tx, org, id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action:
          input.archived === true && !before.archivedAt
            ? 'custom_supplier.archive'
            : 'custom_supplier.update',
        entity: 'custom_supplier',
        entityId: id,
        before: this.supplier(before),
        after: this.supplier(after),
      });
      return this.shown(after, undefined, await this.orgNames(tx, [after]));
    });
  }

  /**
   * Decided 2026-12-26 (owner): the store gives a Manual supplier a logo, kept like an
   * organization's own (storeLogo). A new upload replaces the old one; the old file is kept.
   */
  async setLogo(
    user: AuthUser,
    org: OrgContext,
    id: string,
    file: Express.Multer.File | undefined,
  ) {
    // Known supplier first, so nobody stores files for one that is not theirs.
    await this.db.run(dbContext(user, org), (tx) => this.find(tx, org, id));
    const key = await storeLogo(this.storage, org.organizationId, file);
    return this.changeLogo(user, org, id, key);
  }

  removeLogo(user: AuthUser, org: OrgContext, id: string) {
    return this.changeLogo(user, org, id, null);
  }

  private changeLogo(user: AuthUser, org: OrgContext, id: string, key: string | null) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      await tx.customSupplier.updateMany({
        where: { id, organizationId: org.organizationId },
        data: { logoKey: key, version: { increment: 1 } },
      });
      const after = await this.find(tx, org, id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier.logo',
        entity: 'custom_supplier',
        entityId: id,
        before: { logo: before.logoKey !== null },
        after: { logo: key !== null },
      });
      return this.shown(after, undefined, await this.orgNames(tx, [after]));
    });
  }

  /**
   * Decided 2026-12-13 (owner): the supplier joined ManOrg, so the store moves over to its real
   * account. The store must already be connected with that account (asked or approved). The custom
   * supplier is archived and points at the real one; its open orders stay, so the store can still
   * take them into stock or cancel them. Bringing the supplier back undoes the merge.
   */
  merge(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: MergeCustomSupplierInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      if (before.mergedIntoOrgId)
        throw Errors.conflict('ALREADY_MERGED', 'This supplier already moved to its own account.');
      const link = await tx.contractorLink.findFirst({
        where: {
          contractorOrgId: org.organizationId,
          organizationId: input.organizationId,
          status: { in: ['pending', 'approved'] },
        },
        select: { id: true },
      });
      if (!link)
        throw Errors.unprocessable(
          'NOT_CONNECTED',
          'Connect with this supplier first, then move over.',
        );
      const result = await tx.customSupplier.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          mergedIntoOrgId: input.organizationId,
          archivedAt: before.archivedAt ?? new Date(),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await this.find(tx, org, id);
      const names = await this.orgNames(tx, [after]);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier.merge',
        entity: 'custom_supplier',
        entityId: id,
        before: this.supplier(before),
        after: this.supplier(after, undefined, names),
      });
      return this.shown(after, undefined, names);
    });
  }

  /**
   * Adds one of the store's own items to the supplier's list. Box is the default with the item's
   * case quantity as the pieces in a box; by the piece is always one. An item is listed once.
   */
  addItem(user: AuthUser, org: OrgContext, supplierId: string, input: AddCustomItemInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.find(tx, org, supplierId);
      if (s.archivedAt)
        throw Errors.conflict('SUPPLIER_ARCHIVED', 'Bring this supplier back before adding items.');
      const product = await tx.product.findFirst({
        where: { id: input.productId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, caseQuantity: true },
      });
      if (!product) throw Errors.notFound('Product');
      const listed = await tx.customSupplierItem.findFirst({
        where: {
          organizationId: org.organizationId,
          supplierId,
          productId: product.id,
          archivedAt: null,
        },
        select: { id: true },
      });
      if (listed)
        throw Errors.conflict('ITEM_LISTED', 'This item is already on this supplier’s list.');
      if (input.imageKey) await this.assertImage(org, input.imageKey);
      assertPieceFields(input.unit, input);
      if (input.categoryId) await assertCategory(tx, org, supplierId, input.categoryId);
      const last = await tx.customSupplierItem.aggregate({
        where: { organizationId: org.organizationId, supplierId },
        _max: { sortOrder: true },
      });
      const unitsPerBox =
        input.unit === 'piece' ? 1 : (input.unitsPerBox ?? product.caseQuantity ?? 1);
      const created = await tx.customSupplierItem.create({
        data: {
          organizationId: org.organizationId,
          supplierId,
          productId: product.id,
          supplierName: input.supplierName ?? null,
          categoryId: input.categoryId ?? null,
          unit: input.unit,
          unitsPerBox,
          price: input.price ?? null,
          piecePrice: input.piecePrice ?? null,
          alsoByPiece: input.alsoByPiece ?? false,
          imageKey: input.imageKey ?? null,
          sortOrder: (last._max.sortOrder ?? -1) + 1,
        },
        include: ITEM_INCLUDE,
      });
      const shown = await this.showItem(created);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier_item.add',
        entity: 'custom_supplier_item',
        entityId: created.id,
        after: this.auditItem(created),
      });
      return shown;
    });
  }

  /** Decided 2026-12-29 (owner, issue 167): starred items come first; a mark, not an edit. */
  star(user: AuthUser, org: OrgContext, supplierId: string, itemId: string, starred: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const r = await tx.customSupplierItem.updateMany({
        where: { id: itemId, supplierId, organizationId: org.organizationId },
        data: { starred },
      });
      if (r.count === 0) throw Errors.notFound('Item');
      return { itemId, starred };
    });
  }

  /**
   * Decided 2026-12-29 (owner, issue 167): what the store usually orders from this Manual supplier
   * for a pickup day, by the same rule as for a connected one (usual-order.ts). Boxes and pieces of
   * one item are counted together, and the guess comes back the way the item is ordered now.
   */
  usual(user: AuthUser, org: OrgContext, supplierId: string, date: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.find(tx, org, supplierId);
      const day = new Date(`${date}T00:00:00Z`);
      const from = new Date(day);
      from.setUTCDate(from.getUTCDate() - USUAL_LOOKBACK_DAYS);
      const orders = await tx.customSupplierOrder.findMany({
        where: {
          organizationId: org.organizationId,
          supplierId,
          status: { not: 'cancelled' },
          pickupOn: { gte: from, lt: day },
        },
        orderBy: [{ pickupOn: 'desc' }, { number: 'desc' }],
        take: USUAL_MAX_ORDERS,
        select: {
          pickupOn: true,
          lines: { select: { itemId: true, unit: true, unitsPerBox: true, quantity: true } },
        },
      });
      const { items: guessed, ...rule } = usualQuantities(
        orders.map((o) => ({
          deliveryDate: o.pickupOn.toISOString().slice(0, 10),
          lines: o.lines.map((l) => ({
            productId: l.itemId,
            quantity: l.unit === 'box' ? l.quantity * l.unitsPerBox : l.quantity,
          })),
        })),
        date,
      );
      const now = await tx.customSupplierItem.findMany({
        where: {
          organizationId: org.organizationId,
          supplierId,
          id: { in: guessed.map((g) => g.productId) },
          archivedAt: null,
          product: { deletedAt: null },
        },
        select: { id: true, unit: true, unitsPerBox: true, alsoByPiece: true },
      });
      const byId = new Map(now.map((i) => [i.id, i]));
      const items = guessed.flatMap((g) => {
        const i = byId.get(g.productId);
        if (!i) return [];
        const loose = i.unit === 'piece' || (i.alsoByPiece && g.quantity % i.unitsPerBox !== 0);
        return [
          {
            itemId: i.id,
            unit: loose ? ('piece' as const) : ('box' as const),
            quantity: loose ? g.quantity : Math.ceil(g.quantity / i.unitsPerBox),
            times: g.times,
          },
        ];
      });
      return { ...rule, date, items };
    });
  }

  updateItem(
    user: AuthUser,
    org: OrgContext,
    supplierId: string,
    itemId: string,
    version: number,
    input: UpdateCustomItemInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const { after } = await this.changeItem(tx, user, org, supplierId, itemId, version, input);
      return this.showItem(after);
    });
  }

  /**
   * One change to an item, by the store or by the supplier that looks after the list (issue 167);
   * `via` then says who, next to the person, in the audit log.
   */
  async changeItem(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    supplierId: string,
    itemId: string,
    version: number,
    input: UpdateCustomItemInput,
    via: Record<string, string> = {},
  ): Promise<{ before: ItemRow; after: ItemRow }> {
    await this.find(tx, org, supplierId);
    const before = await tx.customSupplierItem.findFirst({
      where: { id: itemId, organizationId: org.organizationId, supplierId },
      include: ITEM_INCLUDE,
    });
    if (!before) throw Errors.notFound('Item');
    if (input.imageKey) await this.assertImage(org, input.imageKey);
    if (input.categoryId) await assertCategory(tx, org, supplierId, input.categoryId);
    if (input.archived === false && before.archivedAt) {
      const listed = await tx.customSupplierItem.findFirst({
        where: {
          organizationId: org.organizationId,
          supplierId,
          productId: before.productId,
          archivedAt: null,
        },
        select: { id: true },
      });
      if (listed)
        throw Errors.conflict('ITEM_LISTED', 'This item is already on this supplier’s list.');
    }
    const unit = input.unit ?? before.unit;
    assertPieceFields(unit, input);
    // From boxes to pieces: the price of a piece, when saved, becomes the item's price.
    const price =
      input.price === undefined && unit === 'piece' && before.piecePrice !== null
        ? before.piecePrice
        : input.price;
    const unitsPerBox =
      unit === 'piece'
        ? 1
        : (input.unitsPerBox ??
          (input.unit === 'box' && before.unit === 'piece'
            ? (before.product.caseQuantity ?? 1)
            : before.unitsPerBox));
    const result = await tx.customSupplierItem.updateMany({
      where: { id: itemId, organizationId: org.organizationId, version },
      data: {
        unit,
        unitsPerBox,
        ...(input.supplierName !== undefined ? { supplierName: input.supplierName } : {}),
        ...(price !== undefined ? { price } : {}),
        ...(unit === 'piece'
          ? { piecePrice: null, alsoByPiece: false }
          : { piecePrice: input.piecePrice, alsoByPiece: input.alsoByPiece }),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.imageKey !== undefined ? { imageKey: input.imageKey } : {}),
        ...(input.archived !== undefined
          ? { archivedAt: input.archived ? (before.archivedAt ?? new Date()) : null }
          : {}),
        version: { increment: 1 },
      },
    });
    if (result.count === 0) throw Errors.versionConflict();
    const after = await tx.customSupplierItem.findUniqueOrThrow({
      where: { id: itemId },
      include: ITEM_INCLUDE,
    });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action:
        input.archived === true && !before.archivedAt
          ? 'custom_supplier_item.archive'
          : 'custom_supplier_item.update',
      entity: 'custom_supplier_item',
      entityId: itemId,
      before: this.auditItem(before),
      after: { ...this.auditItem(after), ...via },
    });
    return { before, after };
  }

  private auditItem(i: ItemRow) {
    return {
      productId: i.productId,
      name: i.product.name,
      supplierName: i.supplierName,
      category: i.category?.name ?? null,
      unit: i.unit,
      unitsPerBox: i.unitsPerBox,
      price: i.price,
      piecePrice: i.piecePrice,
      alsoByPiece: i.alsoByPiece,
      imageKey: i.imageKey,
      archived: i.archivedAt !== null,
    };
  }

  /**
   * Decided 2026-12-29 (owner, issue 167): a supplier moved over the old way comes back with
   * everything it had, before its account is given access.
   */
  async bringBack(tx: Tx, user: AuthUser, org: OrgContext, id: string): Promise<void> {
    const before = await this.find(tx, org, id);
    if (before.archivedAt) await this.assertNameFree(tx, org, before.name);
    await tx.customSupplier.updateMany({
      where: { id, organizationId: org.organizationId },
      data: { archivedAt: null, mergedIntoOrgId: null, version: { increment: 1 } },
    });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'custom_supplier.update',
      entity: 'custom_supplier',
      entityId: id,
      before: this.supplier(before),
      after: this.supplier(await this.find(tx, org, id)),
    });
  }

  /** Names of the real organizations merged suppliers moved to (any signed-in user reads them). */
  private async orgNames(tx: Tx, rows: { mergedIntoOrgId: string | null }[]) {
    const ids = [
      ...new Set(rows.map((r) => r.mergedIntoOrgId).filter((v): v is string => v !== null)),
    ];
    if (!ids.length) return new Map<string, string>();
    const orgs = await tx.organization.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(orgs.map((o) => [o.id, o.name]));
  }

  private async find(tx: Tx, org: OrgContext, id: string) {
    const s = await tx.customSupplier.findFirst({
      where: { id, organizationId: org.organizationId },
    });
    if (!s) throw Errors.notFound('Supplier');
    return s;
  }

  /** Two working suppliers with the same name would be confused on the Suppliers page. */
  private async assertNameFree(tx: Tx, org: OrgContext, name: string) {
    const same = await tx.customSupplier.findFirst({
      where: {
        organizationId: org.organizationId,
        archivedAt: null,
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (same) throw Errors.conflict('NAME_TAKEN', 'You already have a supplier with this name.');
  }

  /** The photo must be one uploaded for this store's products (POST /market/product-images). */
  private async assertImage(org: OrgContext, key: string) {
    const parsed = parseKey(key);
    if (
      !parsed ||
      parsed.organizationId !== org.organizationId ||
      parsed.kind !== 'product' ||
      !(await this.storage.exists(key))
    ) {
      throw Errors.validation({ imageKey: ['Upload the photo first and send its imageKey.'] });
    }
  }
}
