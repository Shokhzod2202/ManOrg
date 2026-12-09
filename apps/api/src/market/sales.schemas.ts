import { z } from 'zod';

const isoDate = z.iso.date();

export const salesReportQuery = z.object({
  period: z.enum(['today', 'week', 'month']).default('today'),
});
export type SalesReportQuery = z.infer<typeof salesReportQuery>;

/** Decided 2026-12-10 (owner): sales by hour, day, month or product over any range. */
export const salesBreakdownQuery = z
  .object({
    by: z.enum(['hour', 'day', 'month', 'product']).default('day'),
    from: isoDate.optional(),
    to: isoDate.optional(),
    productId: z.uuid().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'from is after to.',
    path: ['from'],
  });
export type SalesBreakdownQuery = z.infer<typeof salesBreakdownQuery>;

/** What was recorded as sold or written off, grouped by entry (one stock-out or one import). */
export const saleEntriesQuery = z
  .object({
    /** The day it was recorded (store's time zone); default today. */
    recordedOn: isoDate.optional(),
    /** Or: the day it counts as sold. */
    soldOn: isoDate.optional(),
  })
  .refine((q) => !(q.recordedOn && q.soldOn), { message: 'Give recordedOn or soldOn, not both.' });
export type SaleEntriesQuery = z.infer<typeof saleEntriesQuery>;

/** Moves sales (whole entries, or single movements) to the time they really happened. */
export const redateSalesSchema = z
  .strictObject({
    entryIds: z.array(z.string().min(1).max(120)).max(100).optional(),
    movementIds: z.array(z.uuid()).max(5000).optional(),
    soldAt: z.string().trim().min(10).max(40),
    reason: z.string().trim().min(1).max(300),
  })
  .refine((v) => (v.entryIds?.length ?? 0) + (v.movementIds?.length ?? 0) > 0, {
    message: 'Give entryIds or movementIds.',
    path: ['entryIds'],
  });
export type RedateSalesInput = z.infer<typeof redateSalesSchema>;
