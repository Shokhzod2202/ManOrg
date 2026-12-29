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

export const addCustomItemSchema = z.strictObject({
  productId: z.uuid(),
  supplierName: supplierName.optional(),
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
export type AddCustomItemInput = z.infer<typeof addCustomItemSchema>;
export type UpdateCustomItemInput = z.infer<typeof updateCustomItemSchema>;
