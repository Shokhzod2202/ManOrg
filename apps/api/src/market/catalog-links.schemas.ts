import { z } from 'zod';

/**
 * CAT-2: search and category filter on the public page.
 * Decided 2026-12-14: `limit` and `offset` page the list. Left out, every matching product is
 * returned, as before.
 */
export const publicCatalogQuery = z.strictObject({
  q: z.string().trim().max(100).default(''),
  type: z.uuid().optional(),
  /** CAT-7: the page's own fetch for the link card (Open Graph); not counted as a view. */
  preview: z.enum(['1']).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
});
export type PublicCatalogQuery = z.infer<typeof publicCatalogQuery>;

/** CAT-3: the distributor's switch for public prices. */
export const catalogLinkSettingsSchema = z.strictObject({ showPrices: z.boolean() });
export type CatalogLinkSettings = z.infer<typeof catalogLinkSettingsSchema>;

/**
 * CAT-4, CAT-5: the visitor's basket, moved to the server once signed in. Quantities are items
 * (boxes are sent as box × box size by the page); the server reprices when the order is placed.
 */
export const catalogOrderSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        quantity: z.number().int().min(1).max(100_000),
      }),
    )
    .min(1, 'Add at least one product.')
    .max(500),
});
export type CatalogOrderInput = z.infer<typeof catalogOrderSchema>;
