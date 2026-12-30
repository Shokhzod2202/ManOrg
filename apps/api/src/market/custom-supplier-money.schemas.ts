import { z } from 'zod';
import { isoDate } from '../common/time';

/** Decided 2026-12-29 (owner, issue 167): what a store owes its Manual suppliers and what it paid. */

const MAX_WON = 2_000_000_000;
const amount = z
  .number()
  .int('Use whole won.')
  .min(1, 'Must be more than 0.')
  .max(MAX_WON, 'This is too much for one payment.');
const method = z.enum(['transfer', 'cash', 'card', 'other']);
const note = z.string().trim().max(500);

/** The day keeping starts and what was owed that morning; negative when the supplier owed the store. */
export const startMoneySchema = z.strictObject({
  startedOn: isoDate,
  openingBalance: z.number().int('Use whole won.').min(-MAX_WON).max(MAX_WON),
});

/** Multipart fields beside the optional receipt file. */
export const logSupplierPaymentSchema = z.strictObject({
  amount: z.coerce.number().pipe(amount),
  paidOn: isoDate,
  method: method.default('transfer'),
  note: note.optional(),
});

export const updateSupplierPaymentSchema = z
  .strictObject({ amount, paidOn: isoDate, method, note: note.nullable() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export const supplierMoneyQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export type StartMoneyInput = z.infer<typeof startMoneySchema>;
export type LogSupplierPaymentInput = z.infer<typeof logSupplierPaymentSchema>;
export type UpdateSupplierPaymentInput = z.infer<typeof updateSupplierPaymentSchema>;
export type SupplierMoneyQuery = z.infer<typeof supplierMoneyQuery>;
