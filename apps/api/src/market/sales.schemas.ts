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

/**
 * Decided 2026-12-10 (owner): how the stock stands: its worth, what is running out and what to
 * order. `cover`: how many days of sales an order should last (default 14).
 */
export const stockStatusQuery = z.object({
  cover: z.coerce.number().int().min(1).max(90).default(14),
  /** Only some items (the summary still counts all). */
  only: z
    .enum(['to_order', 'out', 'low', 'not_selling', 'stopped', 'in_stock', 'expiring'])
    .optional(),
});
export type StockStatusQuery = z.infer<typeof stockStatusQuery>;

/** Owner, 2027-01-01 (Stock Statistics): how far back, for the whole store or one product. */
export const stockHistoryQuery = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
  productId: z.uuid().optional(),
});
export type StockHistoryQuery = z.infer<typeof stockHistoryQuery>;

/** Decided 2026-12-30: the items and days in a kiosk's or POS's sales file, to look up. */
const posText = z.string().trim().min(1).max(200);
export const posCheckSchema = z.strictObject({
  items: z
    .array(
      z
        .strictObject({
          barcode: z.string().trim().min(1).max(64).optional(),
          code: z.string().trim().min(1).max(64).optional(),
          name: posText.optional(),
        })
        .refine((i) => i.barcode || i.code || i.name, 'Give a barcode, a code or a name.'),
    )
    .max(2000),
  days: z.array(isoDate).max(400),
});
export type PosCheckInput = z.infer<typeof posCheckSchema>;
