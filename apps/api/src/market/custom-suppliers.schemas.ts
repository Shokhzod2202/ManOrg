import { z } from 'zod';

/** Decided 2026-12-13 (owner): a store's own private suppliers and what it buys there. */

const name = z.string().trim().min(1, 'Give the supplier a name.').max(120);
const phone = z.string().trim().max(40).nullable();
const note = z.string().trim().max(500).nullable();

export const createCustomSupplierSchema = z.strictObject({
  name,
  phone: phone.optional(),
  note: note.optional(),
});

export const updateCustomSupplierSchema = z
  // Decided 2026-12-13 (owner, #53): autoStockIn is stored and shown only (taken in by hand).
  // Decided 2026-12-22 (owner): `public` lets other stores find it by name and add a copy.
  .strictObject({
    name,
    phone,
    note,
    archived: z.boolean(),
    autoStockIn: z.boolean(),
    public: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

/** Decided 2026-12-13 (owner): the supplier joined ManOrg; move over to its real account. */
export const mergeCustomSupplierSchema = z.strictObject({ organizationId: z.uuid() });

const unit = z.enum(['box', 'piece']);
const unitsPerBox = z.number().int().min(1).max(10_000);
/** Won per ordered unit (per box or per piece); optional, so ordering works without prices. */
const price = z.number().int().min(0).max(100_000_000).nullable();
const imageKey = z.string().trim().min(1).max(200).nullable();

/**
 * Decided 2026-12-29 (issue 163), for an item sold by the box: its price per piece (null divides
 * the box price), and whether it can be ordered by the piece too.
 */
const pieces = { piecePrice: price, alsoByPiece: z.boolean() };

/** Decided 2026-12-29 (issue 164): the supplier's own name for the item; null uses the store's. */
const supplierName = z.string().trim().min(1).max(200).nullable();

/** The fields of an item its supplier may also change on a shared list (issue 167). */
export const customItemFields = { supplierName, unit, unitsPerBox, price, ...pieces };

/** Decided 2026-12-29 (issue 166): one of this supplier's own categories; null is Other. */
const categoryId = z.uuid().nullable();
const categoryName = z.string().trim().min(1, 'Give the category a name.').max(60);

export const createCustomCategorySchema = z.strictObject({ name: categoryName });

/** sortOrder is its place in the list, from 0. archived true takes it off; its items go to Other. */
export const updateCustomCategorySchema = z
  .strictObject({
    name: categoryName,
    sortOrder: z.number().int().min(0).max(1000),
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

/** Puts many items in one category at once, or in Other (null). */
export const moveCustomItemsSchema = z.strictObject({
  categoryId,
  itemIds: z.array(z.uuid()).min(1).max(1000),
});

/**
 * Decided 2026-12-30 (owner, issue 209): an item stands on its own, with the supplier's barcodes and
 * product code. Any code goes, short ones too; only real barcodes link it to a product by itself.
 */
const itemBarcodes = z
  .array(
    z.strictObject({
      barcode: z
        .string()
        .trim()
        .regex(/^[0-9A-Za-z\-.]{1,64}$/, 'Use letters and digits, at most 64.'),
      unitsPerScan: z.number().int().min(1).max(10_000).default(1),
    }),
  )
  .max(10)
  .refine((v) => new Set(v.map((b) => b.barcode)).size === v.length, 'List each barcode once.');
const itemCode = z.string().trim().min(1).max(64).nullable();

/** With productId: one of the store's products. Without: the supplier's own item, by its name. */
export const addCustomItemSchema = z
  .strictObject({
    productId: z.uuid().optional(),
    barcodes: itemBarcodes.optional(),
    productCode: itemCode.optional(),
    supplierName: supplierName.optional(),
    categoryId: categoryId.optional(),
    unit: unit.default('box'),
    unitsPerBox: unitsPerBox.optional(),
    price: price.optional(),
    piecePrice: pieces.piecePrice.optional(),
    alsoByPiece: pieces.alsoByPiece.optional(),
    imageKey: imageKey.optional(),
  })
  .refine((v) => !!v.productId || !!v.supplierName, {
    message: 'Give the item a name, or choose one of your products.',
    path: ['supplierName'],
  });

/**
 * A supplier's price list, many at once. A row is matched to an item on the list by barcode, else
 * by the supplier's product code, else by its name: a match is updated, anything else is added.
 * Sending the same list again changes nothing. It never makes a product.
 */
export const importCustomItemsSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        name: supplierName.unwrap(),
        barcodes: itemBarcodes.optional(),
        productCode: itemCode.optional(),
        /** One of the supplier's own categories by name; made when it is not there yet. */
        category: categoryName.optional(),
        unit: unit.optional(),
        unitsPerBox: unitsPerBox.optional(),
        price: price.optional(),
        piecePrice: pieces.piecePrice.optional(),
        alsoByPiece: pieces.alsoByPiece.optional(),
      }),
    )
    .min(1)
    .max(200),
});

export const updateCustomItemSchema = z
  .strictObject({
    /** Links it to a product of the store, or (null) takes the link off; the item stays whole. */
    productId: z.uuid().nullable(),
    barcodes: itemBarcodes,
    productCode: itemCode,
    supplierName,
    categoryId,
    unit,
    unitsPerBox,
    price,
    ...pieces,
    imageKey,
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export type CreateCustomSupplierInput = z.infer<typeof createCustomSupplierSchema>;
export type UpdateCustomSupplierInput = z.infer<typeof updateCustomSupplierSchema>;
export type MergeCustomSupplierInput = z.infer<typeof mergeCustomSupplierSchema>;
export type CreateCustomCategoryInput = z.infer<typeof createCustomCategorySchema>;
export type UpdateCustomCategoryInput = z.infer<typeof updateCustomCategorySchema>;
export type MoveCustomItemsInput = z.infer<typeof moveCustomItemsSchema>;
export type AddCustomItemInput = z.infer<typeof addCustomItemSchema>;
export type ImportCustomItemsInput = z.infer<typeof importCustomItemsSchema>;
export type UpdateCustomItemInput = z.infer<typeof updateCustomItemSchema>;
