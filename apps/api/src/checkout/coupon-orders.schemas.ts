import { z } from 'zod';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');

/** Decided 2026-12-24 (owner): coupon purchases by day, week or month, and the open lists. */
export const couponOrdersQuerySchema = z.strictObject({
  period: z.enum(['day', 'week', 'month']).default('day'),
  day: day.optional(),
  filter: z.enum(['all', 'to_glance', 'on_hold', 'waiting', 'approved', 'rejected']).default('all'),
});
export type CouponOrdersQuery = z.infer<typeof couponOrdersQuerySchema>;

/** "Looks right" or "Something's wrong" (with a note) on a coupon a bank SMS approved. */
export const couponGlanceSchema = z
  .strictObject({
    result: z.enum(['looks_right', 'something_wrong']),
    note: z.string().trim().max(300).optional(),
  })
  .refine((v) => v.result !== 'something_wrong' || !!v.note, {
    message: 'Say what looks wrong.',
    path: ['note'],
  });
export type CouponGlanceInput = z.infer<typeof couponGlanceSchema>;
