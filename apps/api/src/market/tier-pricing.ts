import { type Tx } from '../database/prisma-client';

/**
 * Store platform M1 (docs/STORE-PLATFORM.md section 5): what a buyer pays.
 * Price = the tier's fixed price for the product when one is in force, else the anchor price less
 * the tier's discount, rounded to whole won. No tier (every bakery link) means the anchor price.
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

/** Applies a tier to an anchor price (null stays null: the product has no price yet). */
export async function priceForTier(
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
