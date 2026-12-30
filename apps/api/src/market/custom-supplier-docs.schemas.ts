import { z } from 'zod';
import { isoDate } from '../common/time';
import { DOCUMENT_KINDS } from './partners.schemas';

/** Decided 2026-12-29 (owner, issue 167): a Manual supplier's business details and documents. */

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullable();

export const supplierDetailsSchema = z
  .strictObject({
    businessNumber: text(40),
    representative: text(120),
    address: text(300),
    phone: text(40),
    invoiceEmail: z.union([z.literal('').transform(() => null), z.email().max(254)]).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

/** Multipart fields beside the file; an empty date means none. */
export const addSupplierDocumentSchema = z.strictObject({
  kind: z.enum(DOCUMENT_KINDS),
  title: z.string().trim().min(1, 'Enter a title.').max(120),
  validUntil: z.preprocess((v) => (v === '' ? undefined : v), isoDate.optional()),
});

export type SupplierDetailsInput = z.infer<typeof supplierDetailsSchema>;
export type AddSupplierDocumentInput = z.infer<typeof addSupplierDocumentSchema>;
