import { z } from 'zod';
import { isoDate } from '../common/time';
import { startMoneySchema } from './custom-supplier-money.schemas';
import { customItemFields } from './custom-suppliers.schemas';

export const offerAccessSchema = z.strictObject({ organizationId: z.uuid() });
export const decideAccessSchema = z.strictObject({ accept: z.boolean() });

/** One of the supplier's own products; null says the barcode or the guess is wrong. */
export const linkSharedItemSchema = z.strictObject({ productId: z.uuid().nullable() });

/** What was owed at the end of a day; negative when the store paid ahead. */
export const proposeBalanceSchema = z.strictObject({
  asOf: isoDate,
  amount: startMoneySchema.shape.openingBalance,
});
export type ProposeBalanceInput = z.infer<typeof proposeBalanceSchema>;
export const confirmBalanceSchema = z.strictObject({ id: z.uuid() });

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
