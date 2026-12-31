import { type AuditActor, type AuditService } from '../audit/audit.service';
import { type Tx } from '../database/prisma-client';
import { barcodeForms } from './gtin';

/** A barcode as products and suppliers' items keep it. */
export interface Code {
  barcode: string;
  unitsPerScan: number;
}

/** What is saved in custom_supplier_items.barcodes. */
export function itemCodes(saved: unknown): Code[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((c: Partial<Code> | null) =>
    typeof c?.barcode === 'string' && c.barcode
      ? [{ barcode: c.barcode, unitsPerScan: Number(c.unitsPerScan) || 1 }]
      : [],
  );
}

/**
 * The shortest code that links by itself. Real product barcodes have 8 digits or more; a short one
 * (11, 333) is some system's own number and means another product elsewhere.
 */
const MIN_AUTO_LENGTH = 8;

/** Every form of the barcodes that may link an item to a product without a person. */
export function linkForms(codes: { barcode: string }[]): string[] {
  const real = codes.map((c) => c.barcode.trim()).filter((c) => c.length >= MIN_AUTO_LENGTH);
  return [...new Set(real.flatMap(barcodeForms))];
}

/** The store's working products by every form of their barcodes. */
export type ProductIndex = Map<string, Set<string>>;

export async function productIndex(tx: Tx, organizationId: string, forms?: string[]) {
  const rows = await tx.productBarcode.findMany({
    where: {
      organizationId,
      product: { deletedAt: null },
      ...(forms ? { barcode: { in: forms } } : {}),
    },
    select: { barcode: true, productId: true },
  });
  const index: ProductIndex = new Map();
  for (const r of rows)
    for (const f of barcodeForms(r.barcode)) {
      const at = index.get(f) ?? new Set<string>();
      at.add(r.productId);
      index.set(f, at);
    }
  return index;
}

/**
 * Decided 2026-12-30 (owner, issue 209): the one product of the store that carries one of these
 * barcodes. No barcode, or barcodes of more than one product: none, a person decides.
 */
export function soleMatch(index: ProductIndex, codes: { barcode: string }[]): string | null {
  const hits = new Set(linkForms(codes).flatMap((f) => [...(index.get(f) ?? [])]));
  return hits.size === 1 ? [...hits][0]! : null;
}

/**
 * After a product got a barcode: suppliers' items without a product that carry the same one are
 * linked to it. The item keeps its own name, so orders still say what the supplier knows, and
 * nothing about the product changes. An item is left alone when its barcodes point at another
 * product too, or when the supplier's list has this product already. Audited.
 */
export async function linkItemsTo(
  tx: Tx,
  audit: AuditService,
  actor: AuditActor,
  organizationId: string,
  productId: string,
): Promise<number> {
  const own = await tx.productBarcode.findMany({
    where: { organizationId, productId, product: { deletedAt: null } },
    select: { barcode: true },
  });
  const forms = linkForms(own);
  if (!forms.length) return 0;
  const items = await tx.customSupplierItem.findMany({
    where: {
      organizationId,
      productId: null,
      OR: forms.map((barcode) => ({ barcodes: { array_contains: [{ barcode }] } })),
    },
    orderBy: { createdAt: 'asc' },
    select: { id: true, supplierId: true, archivedAt: true, barcodes: true },
  });
  let linked = 0;
  for (const i of items) {
    const codes = itemCodes(i.barcodes);
    const index = await productIndex(tx, organizationId, linkForms(codes));
    if (soleMatch(index, codes) !== productId) continue;
    const listed = await tx.customSupplierItem.findFirst({
      where: { organizationId, supplierId: i.supplierId, productId, archivedAt: null },
      select: { id: true },
    });
    if (listed) continue;
    await tx.customSupplierItem.update({ where: { id: i.id }, data: { productId } });
    await audit.record(tx, {
      organizationId,
      actor,
      action: 'custom_supplier_item.link',
      entity: 'custom_supplier_item',
      entityId: i.id,
      before: { productId: null },
      after: { productId, by: 'barcode' },
    });
    linked += 1;
  }
  return linked;
}

/**
 * A barcode kept by a product the clean-up took out of stock (it was only on a supplier's list) is
 * free for a real product: the supplier's item holds its own copy. Audited.
 */
export async function freeSupplierOnlyBarcodes(
  tx: Tx,
  audit: AuditService,
  actor: AuditActor,
  organizationId: string,
  barcodes: string[],
): Promise<void> {
  if (!barcodes.length) return;
  const held = await tx.productBarcode.findMany({
    where: {
      organizationId,
      barcode: { in: barcodes },
      product: { deletedAt: { not: null }, supplierOnlyAt: { not: null } },
    },
    select: { id: true, productId: true, barcode: true, unitsPerScan: true },
  });
  for (const b of held) {
    await tx.productBarcode.delete({ where: { id: b.id } });
    await audit.record(tx, {
      organizationId,
      actor,
      action: 'product.barcode.remove',
      entity: 'product',
      entityId: b.productId,
      before: { barcode: b.barcode, unitsPerScan: b.unitsPerScan },
      after: { reason: 'supplier_only' },
    });
  }
}
