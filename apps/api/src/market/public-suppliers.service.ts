import { Injectable, Logger } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { pageOfSorted, type Pagination } from '../common/pagination';
import { DatabaseService } from '../database/database.service';
import { switchOrganization } from '../database/prisma-client';
import { newKey, parseKey } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import { copyCategories } from './custom-supplier-categories.service';
import { allCodes, itemName, ON_LIST } from './custom-suppliers.service';
import { productIndex, soleMatch } from './item-link';

/** At most this many items are copied in one go, so one request stays short. */
const MAX_ITEMS = 300;
const CONTENT_TYPE: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * Decided 2026-12-29 (owner): "Sort them by their product numbers and their connection (how many
 * stores are subscribed)." Most products first, then most stores, then the name.
 */
export const byReach = (
  a: { id: string; name: string; itemCount: number; storeCount: number },
  b: { id: string; name: string; itemCount: number; storeCount: number },
) =>
  b.itemCount - a.itemCount ||
  b.storeCount - a.storeCount ||
  a.name.localeCompare(b.name) ||
  a.id.localeCompare(b.id);

/**
 * Decided 2026-12-22 (owner): "Enable making public my manual suppliers so that my other
 * organization or my friend's organization can set it up easily just by searching and adding that
 * public manual Supplier to their suppliers tab."
 *
 * - The owner switches a Manual supplier to public (PATCH, `public: true`). It can be found by its
 *   name from any store; its name, logo, phone, note, item count and the owner store's name show.
 * - Adding makes the finder's own copy: a Manual supplier with the same name, logo, phone and note, and
 *   its items with their names, barcodes, codes, box sizes and pictures. An item is linked to the
 *   finder's own product with the same barcode, if it has one; it never makes a product (owner,
 *   2026-12-30, issue 209). Prices do not come along (each store gets its own price).
 * - The copy is the finder's alone: later changes on either side do not reach the other.
 * - Reverses the 2026-12-13 rule "a Manual supplier never shows in search", for public ones only.
 */
@Injectable()
export class PublicSuppliersService {
  private readonly logger = new Logger(PublicSuppliersService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  /** Every public Manual supplier of other organizations, or those whose name has `q`. */
  search(user: AuthUser, org: OrgContext, input: Pagination & { q: string }) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.customSupplier.findMany({
        where: {
          isPublic: true,
          archivedAt: null,
          organizationId: { not: org.organizationId },
          organization: { deletedAt: null },
          ...(input.q ? { name: { contains: input.q, mode: 'insensitive' as const } } : {}),
        },
        select: {
          id: true,
          organizationId: true,
          name: true,
          phone: true,
          note: true,
          logoKey: true,
          addedCount: true,
          organization: { select: { name: true } },
        },
      });
      const listed = [];
      // Item counts are read inside each owner's organization (RLS), one at a time.
      for (const r of rows) {
        await switchOrganization(tx, r.organizationId);
        const itemCount = await tx.customSupplierItem.count({
          where: { supplierId: r.id, ...ON_LIST },
        });
        // The store that shares it buys from it too.
        listed.push({ ...r, itemCount, storeCount: r.addedCount + 1 });
      }
      await switchOrganization(tx, org.organizationId);
      const page = pageOfSorted(listed.sort(byReach), input);
      const mine = await tx.customSupplier.findMany({
        where: {
          organizationId: org.organizationId,
          archivedAt: null,
          copiedFromId: { in: page.items.map((r) => r.id) },
        },
        select: { id: true, copiedFromId: true },
      });
      const added = new Map(mine.map((m) => [m.copiedFromId, m.id]));
      const items = [];
      for (const r of page.items)
        items.push({
          id: r.id,
          name: r.name,
          phone: r.phone,
          note: r.note,
          logoUrl: r.logoKey ? await this.storage.signedUrl(r.logoKey) : null,
          sharedBy: r.organization.name,
          itemCount: r.itemCount,
          storeCount: r.storeCount,
          addedAs: added.get(r.id) ?? null,
        });
      return { items, nextCursor: page.nextCursor };
    });
  }

  /** Makes this store's own copy of a public Manual supplier, with its items. Audited. */
  async add(user: AuthUser, org: OrgContext, id: string) {
    const pictures: { itemId: string; key: string }[] = [];
    const result = await this.db.run(dbContext(user, org), async (tx) => {
      const storeId = org.organizationId;
      const source = await tx.customSupplier.findFirst({
        where: { id, isPublic: true, archivedAt: null, organizationId: { not: storeId } },
        select: {
          id: true,
          organizationId: true,
          name: true,
          phone: true,
          note: true,
          logoKey: true,
        },
      });
      if (!source) throw Errors.notFound('Supplier');
      const already = await tx.customSupplier.findFirst({
        where: { organizationId: storeId, archivedAt: null, copiedFromId: id },
        select: { id: true },
      });
      if (already)
        throw Errors.conflict('ALREADY_ADDED', 'This supplier is already in your Suppliers.');
      const same = await tx.customSupplier.findFirst({
        where: {
          organizationId: storeId,
          archivedAt: null,
          name: { equals: source.name, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (same)
        throw Errors.conflict(
          'NAME_TAKEN',
          'You already have a supplier with this name. Rename or archive it first.',
        );

      const before = await tx.customSupplier.count({
        where: { organizationId: storeId, copiedFromId: id },
      });
      // The owner's list, read inside the owner's organization (RLS).
      await switchOrganization(tx, source.organizationId);
      // Counted once per store, also when the store archived its copy and adds it again. Not an
      // edit of the owner's, so the version stays.
      if (!before)
        await tx.customSupplier.update({ where: { id }, data: { addedCount: { increment: 1 } } });
      let theirs;
      try {
        theirs = await tx.customSupplierItem.findMany({
          where: { supplierId: id, ...ON_LIST },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          take: MAX_ITEMS,
          select: {
            supplierName: true,
            category: { select: { name: true, sortOrder: true, archivedAt: true } },
            unit: true,
            unitsPerBox: true,
            alsoByPiece: true,
            imageKey: true,
            barcodes: true,
            productCode: true,
            product: {
              select: {
                name: true,
                imageUrl: true,
                barcodes: {
                  select: { barcode: true, unitsPerScan: true },
                  orderBy: { createdAt: 'asc' },
                },
              },
            },
          },
        });
      } finally {
        await switchOrganization(tx, storeId);
      }

      const index = await productIndex(tx, storeId);

      const created = await tx.customSupplier.create({
        data: {
          organizationId: storeId,
          name: source.name,
          phone: source.phone,
          note: source.note,
          // A stored logo never changes, so the copy may show the same file.
          logoKey: source.logoKey,
          copiedFromId: id,
          createdById: user.userId,
        },
      });
      // Decided 2026-12-29 (issue 166): its working categories come along, in the owner's order.
      const categoryIds = await copyCategories(
        tx,
        org,
        created.id,
        theirs
          .flatMap((i) => (i.category && !i.category.archivedAt ? [i.category] : []))
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((c) => c.name),
      );
      // Decided 2026-12-30 (owner, issue 209): the items come whole and never make a product. One is
      // linked when exactly one product of this store has its barcode; the first item gets it.
      const used = new Set<string>();
      for (const [i, item] of theirs.entries()) {
        const codes = allCodes(item);
        const match = soleMatch(index, codes);
        const productId = match && !used.has(match) ? match : null;
        if (productId) used.add(productId);
        const row = await tx.customSupplierItem.create({
          data: {
            organizationId: storeId,
            supplierId: created.id,
            productId,
            // Linked: the finder's own name shows until it wants the supplier's (issue 164).
            supplierName: item.supplierName ?? (productId ? null : itemName(item)),
            barcodes: codes.map((c) => ({ ...c })),
            productCode: item.productCode,
            categoryId: categoryIds.get(item.category?.name ?? '') ?? null,
            unit: item.unit,
            unitsPerBox: item.unit === 'piece' ? 1 : item.unitsPerBox,
            alsoByPiece: item.alsoByPiece,
            sortOrder: i,
          },
          select: { id: true },
        });
        const picture = item.imageKey || item.product?.imageUrl;
        if (picture && !productId) pictures.push({ itemId: row.id, key: picture });
      }
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: actorFor(user),
        action: 'custom_supplier.add_public',
        entity: 'custom_supplier',
        entityId: created.id,
        after: { name: created.name, copiedFromId: id, items: theirs.length, linked: used.size },
      });
      return {
        customSupplierId: created.id,
        name: created.name,
        items: theirs.length,
        linked: used.size,
        // Always 0 since 2026-12-30 (issue 209); older apps read it.
        newProducts: 0,
      };
    });
    // Pictures are copied after the copy is saved, so slow storage never holds the transaction.
    // A picture that cannot be copied is left out; the item can get one later.
    for (const pic of pictures) {
      const key = await this.copyPicture(pic.key, org.organizationId);
      if (!key) continue;
      await this.db.run(dbContext(user, org), (tx) =>
        tx.customSupplierItem.updateMany({
          where: { id: pic.itemId, organizationId: org.organizationId, imageKey: null },
          data: { imageKey: key },
        }),
      );
    }
    return result;
  }

  /** The picture as a new file of this store's; none when it cannot be read. */
  private async copyPicture(key: string, storeId: string): Promise<string> {
    const parsed = key ? parseKey(key) : null;
    if (!parsed) return '';
    try {
      const bytes = await this.storage.read(key);
      if (!bytes) return '';
      const fresh = newKey(storeId, 'product', parsed.ext);
      await this.storage.put(fresh, bytes, CONTENT_TYPE[parsed.ext] ?? 'application/octet-stream');
      return fresh;
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'Picture copy failed');
      return '';
    }
  }
}
