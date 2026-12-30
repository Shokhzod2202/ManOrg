import { z } from 'zod';
import { isoDate } from '../common/time';

/** Decided 2026-12-29 (owner, issue 167): tax invoices from suppliers, kept to compare. */

const MAX_WON = 2_000_000_000;
const won = z.number().int('Use whole won.').min(-MAX_WON).max(MAX_WON);
/** Hometax writes it as 8-8-8; the dashes are dropped so the same number always matches. */
const approvalNumber = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[0-9A-Z]{24}$/, 'Hometax numbers have 24 letters and digits.'));
const note = z.string().trim().max(500);
/** An empty form field means it was left out. */
const blank = (v: unknown) => (v === '' ? undefined : v);

/** Multipart fields beside the optional file. */
export const addTaxInvoiceSchema = z.strictObject({
  supplierKind: z.enum(['manual', 'connected']),
  supplierId: z.uuid(),
  issuedOn: isoDate,
  supplyAmount: z.coerce
    .number()
    .pipe(won)
    .refine((n) => n !== 0, 'Enter the amount.'),
  vat: z.coerce.number().pipe(won).default(0),
  approvalNumber: z.preprocess(blank, approvalNumber.optional()),
  note: z.preprocess(blank, note.optional()),
});

export const updateTaxInvoiceSchema = z
  .strictObject({
    issuedOn: isoDate,
    supplyAmount: won.refine((n) => n !== 0, 'Enter the amount.'),
    vat: won,
    approvalNumber: approvalNumber.nullable(),
    note: note.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export const taxInvoicesQuery = z
  .object({ from: isoDate, to: isoDate })
  .refine((q) => q.from <= q.to, { message: 'The first day is after the last.', path: ['from'] });

export type AddTaxInvoiceInput = z.infer<typeof addTaxInvoiceSchema>;
export type UpdateTaxInvoiceInput = z.infer<typeof updateTaxInvoiceSchema>;
export type TaxInvoicesQuery = z.infer<typeof taxInvoicesQuery>;
