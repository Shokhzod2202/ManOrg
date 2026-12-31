import { type Tx } from '../database/prisma-client';

/**
 * Decided 2026-12-30 (owner, issue 209): whether something a store buys is registered where its
 * stock comes from.
 * - `registered`: one of the store's products (and, with a POS, known to that POS)
 * - `not_in_pos`: the store has a POS and this is not registered in it
 * - `not_in_products`: the store has no POS and this is not one of its products
 */
export type StockStatus = 'registered' | 'not_in_pos' | 'not_in_products';

export interface PosStatus {
  posName: string | null;
  of: (productId: string | null | undefined) => StockStatus;
}

export async function posStatus(
  tx: Tx,
  organizationId: string,
  productIds: (string | null | undefined)[],
): Promise<PosStatus> {
  const org = await tx.organization.findUnique({
    where: { id: organizationId },
    select: { posName: true },
  });
  const posName = org?.posName ?? null;
  const ids = [...new Set(productIds.filter((p): p is string => !!p))];
  const live = ids.length
    ? await tx.product.findMany({
        where: { organizationId, id: { in: ids }, deletedAt: null },
        select: { id: true, posRegisteredAt: true },
      })
    : [];
  let good = live.map((p) => p.id);
  if (posName && live.length) {
    const reported = await tx.product.findFirst({
      where: { organizationId, posRegisteredAt: { not: null } },
      select: { id: true },
    });
    good = reported
      ? live.filter((p) => p.posRegisteredAt).map((p) => p.id)
      : await lived(tx, organizationId, good);
  }
  const set = new Set(good);
  return {
    posName,
    of: (id) => (id && set.has(id) ? 'registered' : posName ? 'not_in_pos' : 'not_in_products'),
  };
}

/**
 * Until the POS sync has said which products it has: a product with a price, or stock that did not
 * come from a Manual supplier's order, is a real one. A product made only for a supplier's list has
 * neither.
 */
async function lived(tx: Tx, organizationId: string, ids: string[]): Promise<string[]> {
  const priced = await tx.productPrice.findMany({
    where: { organizationId, productId: { in: ids } },
    distinct: ['productId'],
    select: { productId: true },
  });
  const moved = await tx.stockMovement.findMany({
    where: {
      organizationId,
      productId: { in: ids },
      OR: [{ refType: null }, { refType: { not: 'custom_supplier_order' } }],
    },
    distinct: ['productId'],
    select: { productId: true },
  });
  return [...new Set([...priced, ...moved].map((r) => r.productId))];
}
