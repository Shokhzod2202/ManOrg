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
import { barcodeForms } from './gtin';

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
 *   its items. Each item becomes one of the finder's own items: one they already have with the
 *   same barcode, else a new item with the name, barcodes, box size and picture. How it is ordered
 *   (box of N or piece) comes along; prices do not (each store gets its own price).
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
          where: { supplierId: r.id, archivedAt: null, product: { deletedAt: null } },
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
    const pictures: { productId: string; key: string }[] = [];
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
          where: { supplierId: id, archivedAt: null, product: { deletedAt: null } },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          take: MAX_ITEMS,
          select: {
            supplierName: true,
            category: { select: { name: true, sortOrder: true, archivedAt: true } },
            unit: true,
            unitsPerBox: true,
            alsoByPiece: true,
            imageKey: true,
            product: {
              select: {
                name: true,
                imageUrl: true,
                caseQuantity: true,
                packQuantity: true,
                packUnit: true,
                halalStatus: true,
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

      // The finder's own items, by every form of their barcodes.
      const mine = await tx.productBarcode.findMany({
        where: { organizationId: storeId, product: { deletedAt: null } },
        select: { barcode: true, productId: true },
      });
      const byCode = new Map<string, string>();
      for (const b of mine)
        for (const f of barcodeForms(b.barcode)) if (!byCode.has(f)) byCode.set(f, b.productId);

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
      let newProducts = 0;
      const used = new Set<string>();
      for (const [i, item] of theirs.entries()) {
        const p = item.product;
        let productId = p.barcodes
          .flatMap((b) => barcodeForms(b.barcode))
          .map((f) => byCode.get(f))
          .find((v): v is string => !!v);
        if (!productId) {
          const product = await tx.product.create({
            data: {
              organizationId: storeId,
              name: p.name,
              caseQuantity: p.caseQuantity,
              packQuantity: p.packQuantity,
              packUnit: p.packUnit,
              halalStatus: p.halalStatus,
            },
            select: { id: true },
          });
          productId = product.id;
          const picture = item.imageKey || p.imageUrl;
          if (picture) pictures.push({ productId: product.id, key: picture });
          const codes = p.barcodes.filter((b) => !byCode.has(b.barcode));
          if (codes.length)
            await tx.productBarcode.createMany({
              data: codes.map((b) => ({
                organizationId: storeId,
                productId: product.id,
                barcode: b.barcode,
                unitsPerScan: b.unitsPerScan,
              })),
            });
          for (const b of codes)
            for (const f of barcodeForms(b.barcode)) if (!byCode.has(f)) byCode.set(f, product.id);
          await this.audit.record(tx, {
            organizationId: storeId,
            actor: actorFor(user),
            action: 'product.create',
            entity: 'product',
            entityId: product.id,
            after: { name: p.name, from: 'public_supplier', barcodes: codes.map((b) => b.barcode) },
          });
          newProducts += 1;
        }
        // One line per item of the finder's.
        if (used.has(productId)) continue;
        used.add(productId);
        await tx.customSupplierItem.create({
          data: {
            organizationId: storeId,
            supplierId: created.id,
            productId,
            supplierName: item.supplierName,
            categoryId: categoryIds.get(item.category?.name ?? '') ?? null,
            unit: item.unit,
            unitsPerBox: item.unit === 'piece' ? 1 : item.unitsPerBox,
            alsoByPiece: item.alsoByPiece,
            sortOrder: i,
          },
        });
      }
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: actorFor(user),
        action: 'custom_supplier.add_public',
        entity: 'custom_supplier',
        entityId: created.id,
        after: { name: created.name, copiedFromId: id, items: used.size, newProducts },
      });
      return { customSupplierId: created.id, name: created.name, items: used.size, newProducts };
    });
    // Pictures are copied after the copy is saved, so slow storage never holds the transaction.
    // A picture that cannot be copied is left out; the item can get one later.
    for (const pic of pictures) {
      const key = await this.copyPicture(pic.key, org.organizationId);
      if (!key) continue;
      await this.db.run(dbContext(user, org), (tx) =>
        tx.product.updateMany({
          where: { id: pic.productId, organizationId: org.organizationId, imageUrl: '' },
          data: { imageUrl: key },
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
