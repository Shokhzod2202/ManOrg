import { z } from 'zod';
import { MEMBERSHIP_MAX_DAYS, MEMBERSHIP_MAX_PERCENT, MEMBERSHIP_MAX_PRICE } from './membership';
import { JOIN_RADIUS_MAX_M, JOIN_RADIUS_MIN_M } from './core';
import { PAY_LATER_MAX_DAYS, PAY_LATER_MAX_WON } from './pay-later';

const won = z.number().int().min(1).max(100_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const reason = z.string().trim().min(1, 'Give a reason.').max(500);

export const settingsSchema = z.strictObject({
  bankName: z.string().trim().max(60),
  accountNumber: z
    .string()
    .trim()
    .max(40)
    .regex(/^[0-9- ]*$/, 'Use digits and dashes only.'),
  accountHolder: z.string().trim().max(60),
  autoApproveTransfers: z.boolean(),
  /** Decided 2026-12-10 (owner): coupons have their own switch; left out keeps it as it is. */
  autoApproveCoupons: z.boolean().optional(),
  passMinutes: z.number().int().min(5).max(240).default(30),
  /** Decided 2026-12-10 (owner): points on purchases; left out keeps them as they are. */
  pointsEnabled: z.boolean().optional(),
  /** Percent of the transfer part given as points, 0.01 to 20. */
  pointsRate: z.number().min(0.01).max(20).optional(),
  /** Decided 2026-12-12 (owner): reports of unknown barcodes; left out keeps it as it is. */
  unregisteredReports: z.boolean().optional(),
  /**
   * Decided 2026-12-16 (owner): clients may scan outside the store; off, only once HayPay found
   * them inside it (within joinRadiusM of its pin). Left out keeps it as it is.
   */
  scanAnywhere: z.boolean().optional(),
  /**
   * Decided 2026-12-21 (owner): within this many metres of the store's pin a client is inside the
   * store and is connected automatically. 20 to 500 m; 40 by default. Left out keeps it as it is.
   */
  joinRadiusM: z
    .number()
    .int('Whole metres.')
    .min(JOIN_RADIUS_MIN_M, `At least ${JOIN_RADIUS_MIN_M} m.`)
    .max(JOIN_RADIUS_MAX_M, `At most ${JOIN_RADIUS_MAX_M} m.`)
    .optional(),
  /**
   * Decided 2026-12-18 (owner): percent off the part a client pays by bank transfer (never the
   * coupon part), 0 to 30 with up to 2 decimals. 0 turns it off. Left out keeps it as it is.
   */
  transferDiscount: z
    .number()
    .min(0)
    .max(30)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
      message: 'At most 2 decimals',
    })
    .optional(),
  /** Decided 2026-12-30: Pay later, off by default. Left out keeps each as it is. */
  payLater: z.boolean().optional(),
  /** The most one client may owe, in won. */
  payLaterMax: z.number().int().min(1000).max(PAY_LATER_MAX_WON).optional(),
  /** Days to pay: 1 is by the end of tomorrow. */
  payLaterDays: z.number().int().min(1).max(PAY_LATER_MAX_DAYS).optional(),
  /** Decided 2026-12-30: a membership clients buy with their coupon balance. Off by default. */
  membership: z.boolean().optional(),
  membershipPrice: z.number().int().min(0).max(MEMBERSHIP_MAX_PRICE).optional(),
  membershipDays: z.number().int().min(7).max(MEMBERSHIP_MAX_DAYS).optional(),
  /** Whole percent off the shelf price for members. */
  membershipDiscount: z.number().int().min(1).max(MEMBERSHIP_MAX_PERCENT).optional(),
});
export type SettingsInput = z.infer<typeof settingsSchema>;

export const menuSchema = z.strictObject({
  productIds: z.array(z.uuid()).max(200),
});

export const appPriceSchema = z.strictObject({
  productId: z.uuid(),
  price: won,
  /** First day (Seoul); today when left out. */
  from: day.optional(),
  /** Last day (Seoul); null or left out: until ended. */
  until: day.nullable().optional(),
});
export type AppPriceInput = z.infer<typeof appPriceSchema>;

export const newProductSchema = z.strictObject({
  productId: z.uuid(),
  until: day.nullable().optional(),
});

export const reviewSchema = z
  .strictObject({
    decision: z.enum(['approve', 'reject', 'checked']),
    reason: reason.optional(),
  })
  .refine((v) => v.decision !== 'reject' || !!v.reason, {
    message: 'Give a reason to reject.',
    path: ['reason'],
  });
export type ReviewInput = z.infer<typeof reviewSchema>;

export const refundSchema = z.strictObject({ reason });

export const purchasesQuerySchema = z.strictObject({
  status: z
    .enum(['pending_payment', 'paid', 'checked', 'rejected', 'cancelled', 'refunded'])
    .optional(),
  day: day.optional(),
  clientId: z.uuid().optional(),
});
export type PurchasesQuery = z.infer<typeof purchasesQuerySchema>;

export const offerSchema = z
  .strictObject({ price: won, value: won })
  .refine((v) => v.value >= v.price, {
    message: 'The coupon is worth at least what it costs.',
    path: ['value'],
  });

export const offerPatchSchema = z.strictObject({ active: z.boolean() });

export const adjustSchema = z.strictObject({
  amount: z
    .number()
    .int()
    .min(-100_000_000)
    .max(100_000_000)
    .refine((v) => v !== 0, 'Enter an amount.'),
  reason,
});

export const groupSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  storeIds: z.array(z.uuid()).min(2, 'Choose at least two stores.').max(50),
});
export const groupPatchSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(60).optional(),
    storeIds: z.array(z.uuid()).min(1).max(50).optional(),
  })
  .refine((v) => v.name !== undefined || v.storeIds !== undefined, 'Send name or storeIds.');

export const passCheckSchema = z.strictObject({ code: z.string().trim().min(1).max(200) });

/** Decided 2026-12-10 (owner): the transfers of one day, newest first (Transfers → History). */
export const historyQuerySchema = z.strictObject({ day: day.optional() });
export type HistoryQuery = z.infer<typeof historyQuerySchema>;

/** Decided 2026-12-10 (owner): approve a transfer rejected by mistake; admins, with a reason. */
export const reapproveSchema = z.strictObject({ reason: z.string().trim().min(1).max(300) });

/** Decided 2026-12-10 (owner): the refund requests to look at (pending by default). */
export const refundRequestsQuerySchema = z.strictObject({
  status: z.enum(['pending', 'approved', 'declined', 'cancelled']).default('pending'),
});
export type RefundRequestsQuery = z.infer<typeof refundRequestsQuerySchema>;

export const refundDecisionSchema = z
  .strictObject({
    decision: z.enum(['approve', 'decline']),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .refine((v) => v.decision !== 'decline' || !!v.reason, {
    message: 'Tell the client why.',
    path: ['reason'],
  });
export type RefundDecisionInput = z.infer<typeof refundDecisionSchema>;

/** Decided 2026-12-10 (owner): a text message between a client and a store. */
export const chatMessageSchema = z.strictObject({
  body: z.string().trim().min(1, 'Write a message.').max(1000),
});
export type ChatMessageInput = z.infer<typeof chatMessageSchema>;

export const chatPageSchema = z.strictObject({
  /** Messages older than this time, for scrolling back. */
  before: z.iso.datetime({ offset: true }).optional(),
});
export type ChatPageQuery = z.infer<typeof chatPageSchema>;

/** Decided 2026-12-10 (owner): an admin adds or takes points (taking is how points are used). */
export const pointsAdjustSchema = z.strictObject({
  amount: z
    .number()
    .int()
    .min(-10_000_000)
    .max(10_000_000)
    .refine((n) => n !== 0, 'Use a number other than 0.'),
  reason: z.string().trim().min(1, 'Give a reason.').max(300),
});
export type PointsAdjustInput = z.infer<typeof pointsAdjustSchema>;

/**
 * Decided 2026-12-12 (owner): what the shopper's phone sends about a barcode the store has not
 * registered (multipart; the photo of the barcode, when the camera read it, is in `photo`).
 * `details` is JSON: the forms the phone looked up, what it sent and the server's answer.
 */
export const unregisteredScanSchema = z.strictObject({
  code: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[\x20-\x7e]+$/, 'A barcode is printable characters only.'),
  format: z
    .string()
    .trim()
    .max(32)
    .regex(/^[A-Za-z0-9_-]*$/)
    .optional()
    .transform((v) => v || undefined),
  source: z.enum(['camera', 'typed', 'app']),
  details: z.string().max(4000).optional(),
});
export type UnregisteredScanInput = z.infer<typeof unregisteredScanSchema>;

export const unregisteredListSchema = z.strictObject({
  status: z.enum(['open', 'closed']).default('open'),
});
export type UnregisteredListQuery = z.infer<typeof unregisteredListSchema>;

/** Roadmap "Pre-order and pickup". */
export const PICKUP_MIN_MINUTES = 15;
export const PICKUP_MAX_DAYS = 7;

export const pickupOrderSchema = z.strictObject({
  lines: z
    .array(z.strictObject({ productId: z.uuid(), quantity: z.number().int().min(1).max(99) }))
    .min(1, 'Choose at least one product.')
    .max(50)
    .refine((l) => new Set(l.map((x) => x.productId)).size === l.length, 'One line per product.'),
  pickupAt: z.iso.datetime({ offset: true }),
  note: z.string().trim().max(300).optional(),
});
export type PickupOrderInput = z.infer<typeof pickupOrderSchema>;

export const pickupListSchema = z.strictObject({
  filter: z.enum(['open', 'done']).default('open'),
});
export type PickupListQuery = z.infer<typeof pickupListSchema>;

export const pickupAnswerSchema = z
  .strictObject({
    status: z.enum(['ready', 'collected', 'declined']),
    reason: z.string().trim().min(1).max(300).optional(),
  })
  .refine((v) => v.status !== 'declined' || !!v.reason, {
    message: 'Tell the client why.',
    path: ['reason'],
  });
export type PickupAnswerInput = z.infer<typeof pickupAnswerSchema>;

export const pickupSwitchSchema = z.strictObject({ enabled: z.boolean() });

/** Roadmap "Store AI for shoppers", base version. */
export const askSchema = z.strictObject({ q: z.string().trim().min(1).max(120) });
export type AskQuery = z.infer<typeof askSchema>;

export const itemRequestSchema = z.strictObject({
  text: z.string().trim().min(2).max(120),
  productId: z.uuid().optional(),
});
export type ItemRequestInput = z.infer<typeof itemRequestSchema>;

export const itemRequestListSchema = z.strictObject({
  filter: z.enum(['open', 'done']).default('open'),
});
export type ItemRequestListQuery = z.infer<typeof itemRequestListSchema>;

export const itemRequestAnswerSchema = z.strictObject({
  ids: z.array(z.uuid()).min(1).max(200),
  status: z.enum(['arrived', 'declined']),
  note: z.string().trim().min(1).max(200).optional(),
});
export type ItemRequestAnswerInput = z.infer<typeof itemRequestAnswerSchema>;

export const askSwitchSchema = z.strictObject({ enabled: z.boolean() });
