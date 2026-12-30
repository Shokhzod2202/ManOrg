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
import { type Code, itemCodes, linkForms, productIndex, soleMatch } from './item-link';
import { posStatus, type StockStatus } from './pos-status';
import { USUAL_LOOKBACK_DAYS, USUAL_MAX_ORDERS, usualQuantities } from './usual-order';
import {
  type AddCustomItemInput,
  type CreateCustomSupplierInput,
  type ImportCustomItemsInput,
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
  /** Decided 2026-12-30 (owner, issue 209): null while the store has no product for it. */
  productId: string | null;
  barcodes: unknown;
  productCode: string | null;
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
    barcodes: Code[];
  } | null;
};

/** On the supplier's list now: not taken off, and its product (when it has one) is not deleted. */
export const ON_LIST = {
  archivedAt: null,
  OR: [{ productId: null }, { product: { deletedAt: null } }],
};

type Named = { supplierName: string | null; product: { name: string } | null };
/** The name on orders: the supplier's own, else the store's product. */
export const itemName = (i: Named): string => i.supplierName ?? i.product?.name ?? '';

/** The supplier's own barcodes, then those of the product it is linked to. */
export function allCodes(i: { barcodes: unknown; product: { barcodes: Code[] } | null }): Code[] {
  const own = itemCodes(i.barcodes);
  const has = new Set(own.map((c) => c.barcode));
  return [...own, ...(i.product?.barcodes ?? []).filter((c) => !has.has(c.barcode))];
}

/** What an item keeps of a product when the link goes, so nothing about it is lost. */
export function detached(i: ItemRow) {
  return {
    productId: null,
    supplierName: itemName(i),
    imageKey: i.imageKey || i.product?.imageUrl || null,
    barcodes: allCodes(i),
    productCode: i.productCode ?? i.product?.productCode ?? null,
  };
}

const isArchived = (i: ItemRow) => i.archivedAt !== null || !!i.product?.deletedAt;

/** The item's own barcode: the one that counts one piece, or else the first one added. */
export function itemBarcode(barcodes: Code[]): string | null {
  return (barcodes.find((b) => b.unitsPerScan === 1) ?? barcodes[0])?.barcode ?? null;
}

/** The item of the list a row means: the same barcode, else the same code, else the same name. */
function listedAs(
  list: ItemRow[],
  r: { name: string; barcodes?: Code[]; productCode?: string | null },
): ItemRow | undefined {
  const codes = new Set((r.barcodes ?? []).map((c) => c.barcode));
  const byCode = codes.size
    ? list.find((i) => allCodes(i).some((c) => codes.has(c.barcode)))
    : undefined;
  if (byCode) return byCode;
  const code = r.productCode;
  const same = code ? list.find((i) => i.productCode === code) : undefined;
  if (same) return same;
  const name = r.name.trim().toLowerCase();
  return list.find((i) => {
    if (itemName(i).trim().toLowerCase() !== name) return false;
    // The same name with another barcode or code is another item (another size, say).
    if (codes.size && itemCodes(i.barcodes).length) return false;
    return !(code && i.productCode);
  });
}

const merged = (was: Code[], more: Code[]): Code[] => {
  const given = new Set(more.map((c) => c.barcode));
  return [...more, ...was.filter((c) => !given.has(c.barcode))];
};

/** Nothing in `data` differs from what the item has. */
function sameAs(i: ItemRow, data: Record<string, unknown>): boolean {
  return Object.entries(data).every(([k, v]) =>
    k === 'barcodes'
      ? JSON.stringify(itemCodes(i.barcodes)) === JSON.stringify(v)
      : i[k as keyof ItemRow] === v,
  );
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

  async showItem(i: ItemRow, stockStatus?: StockStatus) {
    const key = i.imageKey || i.product?.imageUrl || null;
    return {
      id: i.id,
      productId: i.productId,
      // The store's own name for it, or the supplier's when the store has no product for it.
      name: i.product?.name ?? itemName(i),
      // Decided 2026-12-29 (issue 164): what the supplier calls it; orders carry this name.
      supplierName: i.supplierName,
      // Decided 2026-12-29 (issue 166): null is Other; an item of a removed category is there too.
      categoryId: i.category && !i.category.archivedAt ? i.categoryId : null,
      productCode: i.productCode ?? i.product?.productCode ?? null,
      barcode: itemBarcode(allCodes(i)),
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
      archived: isArchived(i),
      ...(stockStatus ? { stockStatus } : {}),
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
    const { supplier, items, categories, pos } = await this.db.run(
      dbContext(user, org),
      async (tx) => {
        const s = await this.find(tx, org, id);
        const items = await this.itemRows(tx, org, id);
        const count = items.filter((i) => !isArchived(i)).length;
        const categories = await workingCategories(tx, org, id);
        return {
          supplier: await this.shown(s, count, await this.orgNames(tx, [s])),
          items,
          categories,
          pos: await posStatus(
            tx,
            org.organizationId,
            items.map((i) => i.productId),
          ),
        };
      },
    );
    // Picture links ask the file storage, hundreds of times on a long list: not while a
    // transaction is open (issue 165).
    return {
      ...supplier,
      categories,
      posName: pos.posName,
      items: await Promise.all(items.map((i) => this.showItem(i, pos.of(i.productId)))),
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
   * Adds an item to the supplier's list: one of the store's own products, or (decided 2026-12-30,
   * owner, issue 209) the supplier's item by its name, barcodes and product code. The second never
   * makes a product: it is linked when exactly one product has its barcode, else it stands on its
   * own. Box is the default with the product's case quantity as the pieces in a box; by the piece
   * is always one. An item is listed once.
   */
  addItem(user: AuthUser, org: OrgContext, supplierId: string, input: AddCustomItemInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.find(tx, org, supplierId);
      if (s.archivedAt)
        throw Errors.conflict('SUPPLIER_ARCHIVED', 'Bring this supplier back before adding items.');
      const codes = input.barcodes ?? [];
      const productId = input.productId ?? (await this.matching(tx, org, codes));
      const product = productId ? await this.product(tx, org, productId) : null;
      if (!product) await this.assertNotListed(tx, org, supplierId, input);
      else await this.assertProductNotListed(tx, org, supplierId, product.id);
      if (input.imageKey) await this.assertImage(org, input.imageKey);
      assertPieceFields(input.unit, input);
      if (input.categoryId) await assertCategory(tx, org, supplierId, input.categoryId);
      const last = await tx.customSupplierItem.aggregate({
        where: { organizationId: org.organizationId, supplierId },
        _max: { sortOrder: true },
      });
      const unitsPerBox =
        input.unit === 'piece' ? 1 : (input.unitsPerBox ?? product?.caseQuantity ?? 1);
      const created = await tx.customSupplierItem.create({
        data: {
          organizationId: org.organizationId,
          supplierId,
          productId: product?.id ?? null,
          supplierName: input.supplierName ?? null,
          barcodes: codes,
          productCode: input.productCode ?? null,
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

  /**
   * Decided 2026-12-30 (owner, issue 209): a supplier's price list, many items in one call. A row is
   * an item on the list when it has the same barcode, else the same product code, else the same
   * name; what the row says is then changed, the rest stays. Other rows are added. Never makes a
   * product, and never changes one. Audited per item.
   */
  importItems(user: AuthUser, org: OrgContext, supplierId: string, input: ImportCustomItemsInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.find(tx, org, supplierId);
      if (s.archivedAt)
        throw Errors.conflict('SUPPLIER_ARCHIVED', 'Bring this supplier back before adding items.');
      const where = { organizationId: org.organizationId, supplierId };
      const list = (await this.itemRows(tx, org, supplierId)).filter((i) => !isArchived(i));
      const index = await productIndex(
        tx,
        org.organizationId,
        linkForms([
          ...input.items.flatMap((r) => r.barcodes ?? []),
          ...list.flatMap((i) => itemCodes(i.barcodes)),
        ]),
      );
      const listed = new Set(list.flatMap((i) => (i.productId ? [i.productId] : [])));
      const cats = new Map(
        (await workingCategories(tx, org, supplierId)).map((c) => [c.name.toLowerCase(), c.id]),
      );
      const last = await tx.customSupplierItem.aggregate({ where, _max: { sortOrder: true } });
      let sortOrder = last._max.sortOrder ?? -1;
      const taken = new Set<string>();
      const items: {
        row: number;
        itemId: string;
        name: string;
        productId: string | null;
        result: 'added' | 'updated' | 'unchanged';
      }[] = [];
      for (const [row, r] of input.items.entries()) {
        const problem = (field: string, why: string) =>
          Errors.validation({ [`items.${row}.${field}`]: [why] });
        const codes = r.barcodes ?? [];
        const found = listedAs(list, r);
        if (found && taken.has(found.id))
          throw problem('name', 'Two rows are the same item: ' + r.name);
        let categoryId = r.category ? cats.get(r.category.toLowerCase()) : undefined;
        if (r.category && !categoryId) {
          const c = await tx.customSupplierCategory.create({
            data: { ...where, name: r.category, sortOrder: cats.size },
            select: { id: true },
          });
          categoryId = c.id;
          cats.set(r.category.toLowerCase(), c.id);
        }
        const unit = r.unit ?? found?.unit ?? 'box';
        if (unit === 'piece' && (r.piecePrice != null || r.alsoByPiece))
          throw problem('unit', 'An item sold by the piece has one price.');
        const barcodes = codes.length
          ? merged(found ? itemCodes(found.barcodes) : [], codes)
          : null;
        const match = soleMatch(index, barcodes ?? (found ? itemCodes(found.barcodes) : []));
        const link = !found?.productId && match && !listed.has(match) ? match : null;
        if (link) listed.add(link);
        const data = {
          supplierName: r.name,
          unit,
          unitsPerBox: unit === 'piece' ? 1 : (r.unitsPerBox ?? found?.unitsPerBox ?? 1),
          ...(barcodes ? { barcodes: barcodes.map((c) => ({ ...c })) } : {}),
          ...(r.productCode !== undefined ? { productCode: r.productCode } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(r.price !== undefined ? { price: r.price } : {}),
          ...(unit === 'piece'
            ? { piecePrice: null, alsoByPiece: false }
            : {
                ...(r.piecePrice !== undefined ? { piecePrice: r.piecePrice } : {}),
                ...(r.alsoByPiece !== undefined ? { alsoByPiece: r.alsoByPiece } : {}),
              }),
          ...(link ? { productId: link } : {}),
        };
        let result: 'added' | 'updated' | 'unchanged' = 'added';
        let after: ItemRow;
        if (!found) {
          sortOrder += 1;
          after = await tx.customSupplierItem.create({
            data: { ...where, ...data, sortOrder },
            include: ITEM_INCLUDE,
          });
        } else if (sameAs(found, data)) {
          result = 'unchanged';
          after = found;
        } else {
          result = 'updated';
          after = await tx.customSupplierItem.update({
            where: { id: found.id },
            data: { ...data, version: { increment: 1 } },
            include: ITEM_INCLUDE,
          });
        }
        taken.add(after.id);
        if (result !== 'unchanged')
          await this.audit.record(tx, {
            organizationId: org.organizationId,
            actor: actorFor(user),
            action: found ? 'custom_supplier_item.update' : 'custom_supplier_item.add',
            entity: 'custom_supplier_item',
            entityId: after.id,
            ...(found ? { before: this.auditItem(found) } : {}),
            after: { ...this.auditItem(after), by: 'import' },
          });
        items.push({ row, itemId: after.id, name: r.name, productId: after.productId, result });
      }
      const count = (x: string) => items.filter((i) => i.result === x).length;
      return {
        added: count('added'),
        updated: count('updated'),
        unchanged: count('unchanged'),
        linked: items.filter((i) => i.productId).length,
        items,
      };
    });
  }

  /** The one product of the store with this barcode, when a barcode was given and it is sure. */
  private async matching(tx: Tx, org: OrgContext, codes: Code[]): Promise<string | null> {
    const forms = linkForms(codes);
    if (!forms.length) return null;
    return soleMatch(await productIndex(tx, org.organizationId, forms), codes);
  }

  private async product(tx: Tx, org: OrgContext, id: string) {
    const product = await tx.product.findFirst({
      where: { id, organizationId: org.organizationId, deletedAt: null },
      select: { id: true, caseQuantity: true },
    });
    if (!product) throw Errors.notFound('Product');
    return product;
  }

  private async assertProductNotListed(
    tx: Tx,
    org: OrgContext,
    supplierId: string,
    productId: string,
  ) {
    const listed = await tx.customSupplierItem.findFirst({
      where: { organizationId: org.organizationId, supplierId, productId, archivedAt: null },
      select: { id: true },
    });
    if (listed)
      throw Errors.conflict('ITEM_LISTED', 'This item is already on this supplier’s list.');
  }

  private async assertNotListed(
    tx: Tx,
    org: OrgContext,
    supplierId: string,
    input: AddCustomItemInput,
  ) {
    const list = (await this.itemRows(tx, org, supplierId)).filter((i) => !isArchived(i));
    if (listedAs(list, { ...input, name: input.supplierName! }))
      throw Errors.conflict('ITEM_LISTED', 'This item is already on this supplier’s list.');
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
          ...ON_LIST,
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
    const relinked = input.productId !== undefined && input.productId !== before.productId;
    const productId = relinked ? input.productId! : before.productId;
    const product = relinked && productId ? await this.product(tx, org, productId) : null;
    if (productId && (relinked || (input.archived === false && before.archivedAt)))
      await this.assertProductNotListed(tx, org, supplierId, productId);
    // Without a product the item keeps everything it showed until now.
    const kept = relinked && !productId ? detached(before) : null;
    if (!productId && input.supplierName === null)
      throw Errors.validation({ supplierName: ['Give the item a name.'] });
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
            ? ((product ?? before.product)?.caseQuantity ?? 1)
            : before.unitsPerBox));
    const result = await tx.customSupplierItem.updateMany({
      where: { id: itemId, organizationId: org.organizationId, version },
      data: {
        unit,
        unitsPerBox,
        ...(relinked ? { productId } : {}),
        ...(kept ? { ...kept, barcodes: kept.barcodes.map((c) => ({ ...c })) } : {}),
        ...(input.barcodes !== undefined ? { barcodes: input.barcodes } : {}),
        ...(input.productCode !== undefined ? { productCode: input.productCode } : {}),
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
      name: i.product?.name ?? itemName(i),
      supplierName: i.supplierName,
      barcodes: itemCodes(i.barcodes).map((c) => c.barcode),
      productCode: i.productCode,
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
