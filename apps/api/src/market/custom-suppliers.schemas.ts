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

export const addCustomItemSchema = z.strictObject({
  productId: z.uuid(),
  supplierName: supplierName.optional(),
  categoryId: categoryId.optional(),
  unit: unit.default('box'),
  unitsPerBox: unitsPerBox.optional(),
  price: price.optional(),
  piecePrice: pieces.piecePrice.optional(),
  alsoByPiece: pieces.alsoByPiece.optional(),
  imageKey: imageKey.optional(),
});

export const updateCustomItemSchema = z
  .strictObject({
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
export type UpdateCustomItemInput = z.infer<typeof updateCustomItemSchema>;
