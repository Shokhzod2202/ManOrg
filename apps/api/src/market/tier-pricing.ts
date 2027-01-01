import { type Tx } from '../database/prisma-client';

/**
 * Store platform M1 (docs/store/DESIGN.md section 5): what a buyer pays.
 * Price = the tier's fixed price for the product when one is in force, else the anchor price less
 * the tier's discount, rounded to whole won. No tier (every bakery link) means the anchor price.
 * A sale in force lowers it to the sale price for every buyer (decided 2026-12-08).
 * Runs inside the seller's organization (row-level security).
 */
export interface TierRef {
  id: string;
  discountPercent: number;
}

export function discounted(anchor: number, discountPercent: number): number {
  return Math.round((anchor * (100 - discountPercent)) / 100);
}

/** The buyer's tier at a seller, from their link; null when none is set. */
export async function tierForBuyer(
  tx: Tx,
  sellerId: string,
  buyerId: string,
): Promise<TierRef | null> {
  const link = await tx.contractorLink.findFirst({
    where: { organizationId: sellerId, contractorOrgId: buyerId, status: 'approved' },
    select: { priceTier: { select: { id: true, discountPercent: true } } },
  });
  const tier = link?.priceTier;
  return tier ? { id: tier.id, discountPercent: Number(tier.discountPercent) } : null;
}

/** The tier's fixed price for a product at a moment: a number, or undefined when none applies. */
export async function tierOverrideAt(
  tx: Tx,
  tierId: string,
  productId: string,
  at: Date,
): Promise<number | undefined> {
  const row = await tx.productTierPrice.findFirst({
    where: { tierId, productId, effectiveFrom: { lte: at } },
    orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    select: { unitPrice: true },
  });
  return row?.unitPrice ?? undefined;
}

/** A sale in force at a moment (decided 2026-12-08), or null. */
export async function saleAt(
  tx: Tx,
  productId: string,
  at: Date,
): Promise<{ price: number; endsAt: Date | null } | null> {
  const row = await tx.productSale.findFirst({
    where: {
      productId,
      startsAt: { lte: at },
      OR: [{ endsAt: null }, { endsAt: { gt: at } }],
    },
    orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
    select: { salePrice: true, endsAt: true },
  });
  return row ? { price: row.salePrice, endsAt: row.endsAt } : null;
}

/** The buyer's usual price: the tier applied to the anchor price, before any sale. */
export async function regularPriceForTier(
  tx: Tx,
  tier: TierRef | null,
  productId: string,
  anchor: number | null,
  at: Date,
): Promise<number | null> {
  if (!tier) return anchor;
  const fixed = await tierOverrideAt(tx, tier.id, productId, at);
  if (fixed !== undefined) return fixed;
  return anchor === null ? null : discounted(anchor, tier.discountPercent);
}

/**
 * What the buyer pays at a moment: the usual price, or the sale price when a sale is in force and
 * it is lower (a sale never raises a price). A sale alone prices a product with no anchor price.
 */
export async function priceForTier(
  tx: Tx,
  tier: TierRef | null,
  productId: string,
  anchor: number | null,
  at: Date,
): Promise<number | null> {
  const regular = await regularPriceForTier(tx, tier, productId, anchor, at);
  const sale = await saleAt(tx, productId, at);
  if (!sale) return regular;
  return regular === null ? sale.price : Math.min(regular, sale.price);
}

/** priceForTier for a whole list at once: two queries, however long the list is. */
export async function pricesForTier(
  tx: Tx,
  tier: TierRef | null,
  products: { id: string; anchor: number | null }[],
  at: Date,
): Promise<Map<string, number | null>> {
  const productId = { in: products.map((p) => p.id) };
  const newest = <T extends { productId: string }>(rows: T[]) =>
    // Newest last wins, so the rows are read oldest first.
    new Map(rows.map((r) => [r.productId, r]));
  const fixed = newest(
    tier
      ? await tx.productTierPrice.findMany({
          where: { tierId: tier.id, productId, effectiveFrom: { lte: at } },
          orderBy: [{ effectiveFrom: 'asc' }, { createdAt: 'asc' }],
          select: { productId: true, unitPrice: true },
        })
      : [],
  );
  const sales = newest(
    await tx.productSale.findMany({
      where: { productId, startsAt: { lte: at }, OR: [{ endsAt: null }, { endsAt: { gt: at } }] },
      orderBy: [{ startsAt: 'asc' }, { createdAt: 'asc' }],
      select: { productId: true, salePrice: true },
    }),
  );
  return new Map(
    products.map(({ id, anchor }) => {
      const regular =
        fixed.get(id)?.unitPrice ??
        (tier && anchor !== null ? discounted(anchor, tier.discountPercent) : anchor);
      const sale = sales.get(id)?.salePrice;
      if (sale === undefined) return [id, regular];
      return [id, regular === null ? sale : Math.min(regular, sale)];
    }),
  );
}
