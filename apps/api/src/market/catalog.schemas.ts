import { z } from 'zod';
import { paginationSchema } from '../common/pagination';

/** Store platform M1 (docs/store/DESIGN.md section 5). */
const money = z.number().int().min(0).max(1_000_000_000);
const isoDate = z.iso.date();

export const barcodeSchema = z.strictObject({
  barcode: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z\-.]{4,64}$/, 'Use 4 to 64 letters or digits.'),
  unitsPerScan: z.number().int().min(1).max(10_000).default(1),
});

const productFields = {
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  productCode: z.string().trim().min(1).max(64).nullable(),
  packQuantity: z.number().positive().max(1_000_000).nullable(),
  packUnit: z.enum(['g', 'kg', 'pc', 'L', 'mL']).nullable(),
  /** Decided 2026-12-08 (owner): packs in one case or box (12 for 12 × 630 g). */
  caseQuantity: z.number().int().min(1).max(10_000).nullable(),
  /**
   * Decided 2026-12-08 (owner): how stores order it: by the box only, the item only, or both
   * (the store switches). Only applies with a box size (`caseQuantity`).
   */
  sellUnit: z.enum(['box', 'item', 'both']),
  halalStatus: z.enum(['halal', 'not_halal', 'unknown']),
  halalCertNo: z.string().trim().max(120).nullable(),
  halalCertUntil: isoDate.nullable(),
  hidden: z.boolean(),
  available: z.boolean(),
  shelfLifeDays: z.number().int().min(1).max(3650).nullable(),
  /** Decided 2026-12-08 (owner): the expiry date shown in the catalog. */
  expiryDate: isoDate.nullable(),
  /** From POST /product-images; null removes the picture. */
  imageKey: z.string().trim().min(1).max(300).nullable(),
  /** Decided 2026-12-10 (owner): more pictures, in order, opened from the first one. */
  moreImageKeys: z.array(z.string().trim().min(1).max(300)).max(7),
  typeId: z.uuid().nullable(),
};

export const createMarketProductSchema = z.strictObject({
  ...productFields,
  productCode: productFields.productCode.optional(),
  packQuantity: productFields.packQuantity.optional(),
  packUnit: productFields.packUnit.optional(),
  caseQuantity: productFields.caseQuantity.optional(),
  sellUnit: productFields.sellUnit.default('box'),
  halalStatus: productFields.halalStatus.default('unknown'),
  halalCertNo: productFields.halalCertNo.optional(),
  halalCertUntil: productFields.halalCertUntil.optional(),
  hidden: productFields.hidden.default(false),
  available: productFields.available.default(true),
  shelfLifeDays: productFields.shelfLifeDays.optional(),
  expiryDate: productFields.expiryDate.optional(),
  imageKey: productFields.imageKey.optional(),
  moreImageKeys: productFields.moreImageKeys.default([]),
  typeId: productFields.typeId.optional(),
  anchorPrice: money.optional(),
  barcodes: z.array(barcodeSchema).max(20).default([]),
});

export const updateMarketProductSchema = z
  .strictObject({
    ...productFields,
    /**
     * Decided 2026-12-10 (owner): a product has one barcode, set in its edit form. It replaces
     * the product's barcodes; null removes them.
     */
    barcode: barcodeSchema.shape.barcode.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

/**
 * Decided 2026-12-16 (owner): change many products at once from the Products list's select
 * mode. Only the four list switches can change this way: halal status, category, available to
 * order and shown to stores. Setting values is a retry-safe action, so it needs no key.
 */
export const bulkUpdateProductsSchema = z.strictObject({
  ids: z
    .array(z.uuid())
    .min(1, 'Select at least one product.')
    .max(500)
    .transform((ids) => [...new Set(ids)]),
  changes: z
    .strictObject({
      halalStatus: productFields.halalStatus,
      typeId: productFields.typeId,
      available: productFields.available,
      hidden: productFields.hidden,
    })
    .partial()
    .refine((v) => Object.keys(v).length > 0, 'Change at least one field.'),
});

const flag = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === 'true'));

export const listMarketProductsSchema = paginationSchema.extend({
  q: z.string().trim().max(120).default(''),
  include_hidden: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  /**
   * Decided 2026-12-08 (owner): filters. `category` is a category (product type) id, or `none`
   * for products without one.
   */
  category: z.union([z.uuid(), z.literal('none')]).optional(),
  halal: z.enum(['halal', 'not_halal', 'unknown']).optional(),
  available: flag,
  hidden: flag,
  on_sale: flag,
  /** Decided 2026-12-09 (owner): products with (true) or without (false) a barcode. */
  has_barcode: flag,
  /**
   * Decided 2026-12-08 (owner): exact product codes, comma separated, for matching pictures to
   * products by file name. At most 200.
   */
  codes: z
    .string()
    .trim()
    .max(5000)
    .optional()
    .transform((v) =>
      v === undefined
        ? undefined
        : [
            ...new Set(
              v
                .split(',')
                .map((c) => c.trim())
                .filter(Boolean),
            ),
          ],
    )
    .pipe(z.array(z.string().max(64)).max(200).optional()),
});

export const priceSchema = z.strictObject({ unitPrice: money });

/**
 * Decided 2026-12-08 (owner): put a product on sale. `until` is the last sale day (Seoul);
 * null keeps the sale until it is ended.
 */
export const saleSchema = z.strictObject({
  salePrice: money,
  until: isoDate.nullable().default(null),
});
/** Decided 2026-12-29 (owner): false takes a store's product out of its stock lists. */
export const sellingSchema = z.strictObject({ selling: z.boolean() });
export const tierPriceSchema = z.strictObject({ unitPrice: money.nullable() });

export const createTierSchema = z.strictObject({
  name: z.string().trim().min(1, 'Enter a name.').max(40),
  discountPercent: z.number().min(0).max(100).multipleOf(0.01),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export const updateTierSchema = z
  .strictObject({
    name: createTierSchema.shape.name,
    discountPercent: createTierSchema.shape.discountPercent,
    sortOrder: z.number().int().min(0).max(1000),
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export const setCustomerTierSchema = z.strictObject({ tierId: z.uuid().nullable() });

/** Decided 2026-12-06: a seller's terms for one store. */
export const customerTermsSchema = z.strictObject({
  tierId: z.uuid().nullable(),
  deliveryWeekdays: z.array(z.number().int().min(0).max(6)).max(7),
  cutoffDaysBefore: z.number().int().min(0).max(14),
  cutoffTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM, e.g. 15:00.')
    .nullable(),
  minOrderValue: z.number().int().min(0).max(1_000_000_000).nullable(),
});
export type CustomerTermsInput = z.infer<typeof customerTermsSchema>;

/**
 * Owner, 2027-01-01: a Telegram name as people paste it (@name, t.me/name or a full link), kept as
 * the name alone. Telegram's own rule: 5 to 32 letters, digits and _, starting with a letter.
 */
export const telegramName = z
  .string()
  .trim()
  .max(100)
  .transform((v) =>
    v.replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, '').replace(/^@|\/$/g, ''),
  )
  .refine((v) => /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v), 'Use a Telegram name, e.g. @halal_mart.');

export const updateProfileSchema = z
  .strictObject({
    address: z.string().trim().max(300).nullable(),
    phone: z.string().trim().max(40).nullable(),
    contactEmail: z.email().max(254).nullable(),
    contactTelegram: telegramName.nullable(),
    description: z.string().trim().max(1000).nullable(),
    directoryListed: z.boolean(),
    /** Decided 2026-12-08 (owner): business details shown to trading partners (Documents). */
    businessNumber: z.string().trim().max(40).nullable(),
    representative: z.string().trim().max(120).nullable(),
    invoiceEmail: z.email().max(254).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export const directorySchema = paginationSchema.extend({
  q: z.string().trim().max(120).default(''),
});

export type CreateMarketProductInput = z.infer<typeof createMarketProductSchema>;
export type UpdateMarketProductInput = z.infer<typeof updateMarketProductSchema>;
export type BulkUpdateProductsInput = z.infer<typeof bulkUpdateProductsSchema>;
export type ListMarketProductsInput = z.infer<typeof listMarketProductsSchema>;
export type BarcodeInput = z.infer<typeof barcodeSchema>;
export type CreateTierInput = z.infer<typeof createTierSchema>;
export type UpdateTierInput = z.infer<typeof updateTierSchema>;
/** Decided 2026-12-10 (owner, ORG-2): the organization's new name. */
export const renameSchema = z.strictObject({
  name: z.string().trim().min(1, 'Enter a name.').max(120, 'Use at most 120 characters.'),
});
export type RenameInput = z.infer<typeof renameSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type DirectoryInput = z.infer<typeof directorySchema>;

export const searchSchema = z.object({ q: z.string().trim().max(120).default('') });
export type SaleInput = z.infer<typeof saleSchema>;

/** Decided 2026-12-10 (owner): the delivery day the usual-order guess is for. */
export const usualOrderQuery = z.strictObject({ date: isoDate });
