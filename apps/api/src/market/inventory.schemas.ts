import { z } from 'zod';

/** Store platform M3 (docs/store/DESIGN.md section 6). */
const qty = z.number().int().min(1).max(1_000_000);
const isoDate = z.iso.date();

export const stockQuerySchema = z.object({
  q: z.string().trim().max(120).default(''),
  location_id: z.uuid().optional(),
});

export const locationSchema = z.strictObject({ name: z.string().trim().min(1).max(80) });
export const updateLocationSchema = z
  .strictObject({ name: z.string().trim().min(1).max(80), archived: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export const receiveSchema = z.strictObject({
  locationId: z.uuid().optional(),
  note: z.string().trim().max(300).optional(),
  lines: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        quantity: qty,
        expiresOn: isoDate.optional(),
        lotCode: z.string().trim().max(64).optional(),
        /** Decided 2026-12-09 (owner): what one item cost, for profit. Optional. */
        unitCost: z.number().int().min(0).max(100_000_000).optional(),
      }),
    )
    .min(1)
    .max(200),
});

/** Decided 2026-12-10 (owner): a delivery's items taken out of stock again for a correction. */
export const takeOutDeliverySchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        /** This store's own product, as the delivery put it in stock. */
        productId: z.uuid(),
        quantity: z.number().int().min(0).max(1_000_000),
      }),
    )
    .min(1)
    .max(200),
  reason: z.string().trim().max(200).optional(),
});

export const receiveDeliverySchema = z.strictObject({
  locationId: z.uuid().optional(),
  lines: z
    .array(
      z.strictObject({
        /** The supplier's product on the delivery line. */
        supplierProductId: z.uuid(),
        /**
         * This store's own product; remembered for next time. Optional when a barcode matches or
         * the match is remembered.
         */
        productId: z.uuid().optional(),
        /**
         * Decided 2026-12-09 (owner): add the supplier's product as a new item of this store (its
         * name, pack and barcodes). Admins only.
         */
        create: z.boolean().optional(),
        /** Defaults to the delivered quantity. 0 skips the line. */
        quantity: z.number().int().min(0).max(1_000_000).optional(),
        expiresOn: isoDate.optional(),
        lotCode: z.string().trim().max(64).optional(),
      }),
    )
    .max(200)
    .default([]),
});

/**
 * Decided 2026-12-10 (owner): a sale can be recorded for an earlier time (`soldAt`, for the whole
 * entry or per line; see sale-time.ts), a line can name its product by id, barcode or product code
 * (what a POS export has), and `importKey` makes a repeated import a no-op. Back-dating needs an
 * admin.
 */
const saleTime = z.string().trim().min(10).max(40);
export const stockOutSchema = z.strictObject({
  kind: z.enum(['sale', 'waste']),
  reason: z.string().trim().max(300).optional(),
  soldAt: saleTime.optional(),
  importKey: z.string().trim().min(1).max(120).optional(),
  lines: z
    .array(
      z
        .strictObject({
          productId: z.uuid().optional(),
          barcode: z.string().trim().min(1).max(64).optional(),
          productCode: z.string().trim().min(1).max(64).optional(),
          quantity: qty,
          lotId: z.uuid().optional(),
          /** Decided 2026-12-09: the price charged for one item, e.g. from a scale label (won). */
          unitPrice: z.number().int().min(0).max(100_000_000).optional(),
          soldAt: saleTime.optional(),
        })
        .refine(
          (l) => [l.productId, l.barcode, l.productCode].filter(Boolean).length === 1,
          'Give exactly one of productId, barcode or productCode.',
        ),
    )
    .min(1)
    .max(1000),
});

export const adjustSchema = z.strictObject({
  productId: z.uuid(),
  lotId: z.uuid().optional(),
  locationId: z.uuid().optional(),
  quantity: z
    .number()
    .int()
    .min(-1_000_000)
    .max(1_000_000)
    .refine((n) => n !== 0, 'Use a number other than 0.'),
  reason: z.string().trim().min(1, 'Say why.').max(300),
});

export const countSchema = z.strictObject({
  locationId: z.uuid().optional(),
  lines: z
    .array(
      z.strictObject({
        productId: z.uuid(),
        counted: z.number().int().min(0).max(1_000_000),
        /**
         * Decided 2026-12-15: when set, the count applies to the lot with this expiry and no lot
         * code (null is the lot with no expiry date). Left out, the count sets the whole amount
         * on hand at the location: soonest expiry first, surplus on the no-expiry lot.
         */
        expiresOn: isoDate.nullable().optional(),
      }),
    )
    .min(1)
    .max(500)
    // Decided 2026-12-22: each line is applied against the same starting number, so an item
    // listed twice would be counted wrong. Add the shelves together into one line instead.
    .superRefine((lines, ctx) => {
      const seen = new Set<string>();
      lines.forEach((l, i) => {
        if (seen.has(l.productId))
          ctx.addIssue({
            code: 'custom',
            path: [i, 'productId'],
            message: 'This item is already in the count. Add the numbers together into one line.',
          });
        seen.add(l.productId);
      });
    }),
  /** Where in the store, e.g. "aisle 3"; shown to the admin who approves. */
  note: z.string().trim().max(200).optional(),
});

export const countsQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
});

/** Decided 2026-12-06 (store plan): an admin approves or rejects an employee's count. */
export const reviewCountSchema = z
  .strictObject({
    approve: z.boolean(),
    note: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.approve || !!v.note, {
    message: 'Say why, so the person can count again.',
    path: ['note'],
  });

export const movementsQuerySchema = z.object({
  product_id: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const expiringQuerySchema = z.object({
  /**
   * When omitted, the organization's near-expiry window is used (nearExpiryDays, or 7 when
   * that is null). Lots already expired are included either way.
   */
  days: z.coerce.number().int().min(0).max(365).optional(),
});

export const stockSettingsSchema = z
  .strictObject({
    expiryAlertDays: z
      .array(z.number().int().min(0).max(365))
      .max(5)
      .refine((d) => new Set(d).size === d.length, 'List each day once.')
      .optional(),
    /** Decided 2026-12-11 (owner): deliveries this store accepts go into stock by themselves. */
    autoReceiveDeliveries: z.boolean().optional(),
    /**
     * Decided 2026-12-15: days ahead the Near expiry list and the daily count use.
     * Null stores the default (7).
     */
    nearExpiryDays: z.number().int().min(0).max(365).nullable().optional(),
    /**
     * Decided 2026-12-30 (owner, issue 209): the POS the store's products come from, such as
     * UP Solution. Null: it has none.
     */
    posName: z.string().trim().min(1).max(40).nullable().optional(),
  })
  .refine(
    (v) =>
      v.expiryAlertDays !== undefined ||
      v.autoReceiveDeliveries !== undefined ||
      v.nearExpiryDays !== undefined ||
      v.posName !== undefined,
    'Send at least one setting.',
  );
export type StockSettingsInput = z.infer<typeof stockSettingsSchema>;

/** The products the store's POS has, as its sync reports them: by product id or barcode. */
export const posProductsSchema = z.strictObject({
  products: z
    .array(
      z
        .strictObject({
          productId: z.uuid().optional(),
          barcode: z.string().trim().min(1).max(64).optional(),
        })
        .refine((v) => !!v.productId !== !!v.barcode, 'Give a productId or a barcode.'),
    )
    .min(1)
    .max(1000),
});
export type PosProductsInput = z.infer<typeof posProductsSchema>;

/** How far back the list of unregistered products looks. */
export const unregisteredQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(60),
});

/** Decided 2026-12-13 (owner, #53): Auto Stock In for one supplier of this store. */
export const supplierAutoStockInSchema = z.strictObject({ on: z.boolean() });
export type SupplierAutoStockInInput = z.infer<typeof supplierAutoStockInSchema>;

/**
 * Decided 2026-12-19 (owner): fix a batch's expiry date that was logged by mistake.
 * `was` is the date the person saw (null for a batch with no date); if the batch changed
 * since, the fix is refused with 409 so nobody overwrites a newer fix.
 */
export const lotExpirySchema = z
  .strictObject({
    expiresOn: isoDate.refine((d) => d >= '2000-01-01' && d <= '2100-12-31', 'Pick a real date.'),
    was: isoDate.nullable(),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.expiresOn !== v.was, { message: 'Pick a different date.', path: ['expiresOn'] });
export type LotExpiryInput = z.infer<typeof lotExpirySchema>;

export type StockQuery = z.infer<typeof stockQuerySchema>;
export type ReceiveInput = z.infer<typeof receiveSchema>;
export type ReceiveDeliveryInput = z.infer<typeof receiveDeliverySchema>;
export type TakeOutDeliveryInput = z.infer<typeof takeOutDeliverySchema>;
export type StockOutInput = z.infer<typeof stockOutSchema>;
export type AdjustInput = z.infer<typeof adjustSchema>;
export type CountInput = z.infer<typeof countSchema>;
export type MovementsQuery = z.infer<typeof movementsQuerySchema>;
export type ExpiringQuery = z.infer<typeof expiringQuerySchema>;
export type CountsQuery = z.infer<typeof countsQuerySchema>;
