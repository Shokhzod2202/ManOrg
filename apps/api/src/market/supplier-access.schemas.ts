import { z } from 'zod';
import { customItemFields } from './custom-suppliers.schemas';

export const offerAccessSchema = z.strictObject({ organizationId: z.uuid() });
export const decideAccessSchema = z.strictObject({ accept: z.boolean() });

/** One of the supplier's own products; null says the barcode or the guess is wrong. */
export const linkSharedItemSchema = z.strictObject({ productId: z.uuid().nullable() });

/** What the supplier may change on an item. The category, photo and star stay the store's. */
const { supplierName, unit, unitsPerBox, price, piecePrice, alsoByPiece } = customItemFields;
export const updateSharedItemSchema = z
  .strictObject({
    supplierName,
    unit,
    unitsPerBox,
    price,
    piecePrice,
    alsoByPiece,
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');
export type UpdateSharedItemInput = z.infer<typeof updateSharedItemSchema>;
