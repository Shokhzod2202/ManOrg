import { z } from 'zod';
import { email, password, personName } from '../auth/auth.schemas';
import { koreanMobile } from '../checkout/core';

/** AUTH-1: a Korean mobile number (010…), stored as +82. */
export const phone = z
  .string()
  .trim()
  .max(30)
  .transform((v, ctx) => {
    const p = koreanMobile(v);
    if (!p) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a Korean mobile number, e.g. 010-1234-5678.',
      });
      return z.NEVER;
    }
    return p;
  });

/**
 * Decided 2026-12-18 (owner): name, mobile number and password are required; email is optional
 * (an empty field counts as none). Without an email, "Forgot password" cannot reach the client.
 */
export const signUpSchema = z.strictObject({
  name: personName,
  email: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    email.optional(),
  ),
  password,
  phone,
});
export type SignUpInput = z.infer<typeof signUpSchema>;

/** Decided 2026-12-18 (owner): a client signs in with the mobile number and password too. */
export const phoneSignInSchema = z.strictObject({
  phone,
  password: z.string().min(1).max(200),
});
export type PhoneSignInInput = z.infer<typeof phoneSignInSchema>;

/** Decided 2026-12-10 (owner): the name the client's bank shows on a transfer. */
const senderName = z.string().trim().min(1, 'Type the name your bank shows.').max(60);

export const updateMeSchema = z
  .strictObject({
    name: personName.optional(),
    phone: phone.optional(),
    bankHolderName: z.string().trim().max(60).optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.phone !== undefined || v.bankHolderName !== undefined,
    'Send name, phone or bank holder name.',
  );
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

/**
 * Decided 2026-12-10 (owner): an existing store or bakery account starts shopping with the same
 * email and password; the client profile only needs the mobile number.
 */
export const startShoppingSchema = z.strictObject({ phone });
export type StartShoppingInput = z.infer<typeof startShoppingSchema>;

export const joinSchema = z.strictObject({ source: z.enum(['link', 'qr']).default('link') });

/**
 * Decided 2026-12-16 (owner): where the client is when they tap Scan, from the phone's location.
 * Read only then, never in the background.
 */
export const hereSchema = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export type HereInput = z.infer<typeof hereSchema>;

export const addLineSchema = z.union([
  z.strictObject({ code: z.string().trim().min(1).max(64) }),
  z.strictObject({ productId: z.uuid(), quantity: z.number().int().min(1).max(999).default(1) }),
]);
export type AddLineInput = z.infer<typeof addLineSchema>;

export const lineQuantitySchema = z.strictObject({ quantity: z.number().int().min(1).max(999) });

export const paySchema = z.strictObject({
  couponAmount: z.number().int().min(0).max(100_000_000).default(0),
  /** Decided 2026-12-30: take the items now and send the transfer part by a date. */
  payLater: z.boolean().default(false),
});

export const couponOrderSchema = z.strictObject({ offerId: z.uuid() });

export const purchasesQuerySchema = z.strictObject({
  status: z
    .enum(['pending_payment', 'paid', 'checked', 'rejected', 'cancelled', 'refunded'])
    .optional(),
});

/** Decided 2026-12-10 (owner): "I have sent it" carries the sender name with the proof file. */
export const sentSchema = z.strictObject({ senderName });
export type SentInput = z.infer<typeof sentSchema>;

/**
 * Decided 2026-12-10 (owner): a client asks for a refund. The account the transfer part goes back
 * to is required when part of the purchase was paid by transfer (checked in the service).
 */
export const refundRequestSchema = z.strictObject({
  reason: z.string().trim().min(1, 'Say why you want a refund.').max(500),
  refundAccount: z.string().trim().max(120).optional(),
});
export type RefundRequestInput = z.infer<typeof refundRequestSchema>;
