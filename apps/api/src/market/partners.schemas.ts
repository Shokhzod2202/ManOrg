import { z } from 'zod';

/**
 * Decided 2026-12-08 (owner): a store's page for each supplier has starred products, a chat with
 * the supplier and documents both sides share (docs/DECISIONS.md).
 */
const isoDate = z.iso.date();
const key = z.string().trim().min(1).max(300);

export const starSchema = z.strictObject({ starred: z.boolean() });

export const messagesQuerySchema = z.object({
  /** Messages sent before this time (ISO), for older pages. */
  before: z.iso.datetime({ offset: true }).optional(),
});

export const sendMessageSchema = z
  .strictObject({
    body: z.string().trim().max(2000).default(''),
    /** From POST /market/chat-images. */
    imageKey: key.nullable().default(null),
  })
  .refine((v) => v.body !== '' || v.imageKey !== null, {
    message: 'Write a message or add a photo.',
    path: ['body'],
  });

export const DOCUMENT_KINDS = ['business_registration', 'halal_certificate', 'other'] as const;

export const createDocumentSchema = z.strictObject({
  kind: z.enum(DOCUMENT_KINDS),
  title: z.string().trim().min(1, 'Enter a title.').max(120),
  /** From POST /market/document-files. */
  fileKey: key,
  validUntil: isoDate.nullable().default(null),
});

/** A buyer's business details as its seller uses them (invoices, tax invoices). */
export const businessDetailsSchema = z.strictObject({
  businessName: z.string().trim().min(1, 'Enter the business name.').max(120),
  businessNumber: z.string().trim().max(40).nullable().default(null),
  representative: z.string().trim().max(120).nullable().default(null),
  address: z.string().trim().max(300).nullable().default(null),
  phone: z.string().trim().max(40).nullable().default(null),
  invoiceEmail: z.email().max(254).nullable().default(null),
});

export const detailChangeSchema = z.strictObject({ details: businessDetailsSchema });

export const decideChangeSchema = z.strictObject({
  accept: z.boolean(),
  note: z.string().trim().max(500).nullable().default(null),
});

export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;
export type BusinessDetails = z.infer<typeof businessDetailsSchema>;
export type DecideChangeInput = z.infer<typeof decideChangeSchema>;
