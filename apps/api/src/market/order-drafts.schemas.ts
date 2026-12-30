import { z } from 'zod';
import { isoDate } from '../common/time';

/** Decided 2026-12-08 (owner): the truck's saved orders. */
const line = z.strictObject({
  productId: z.uuid(),
  quantity: z.number().int().min(1).max(100_000),
  /** What the person saw, for the truck list only; placing the order prices it again. */
  name: z.string().trim().min(1).max(200),
  unitPrice: z.number().int().min(0).max(1_000_000_000).nullable(),
  /** Decided 2026-12-29 (issue 163): what a Manual supplier's line counts; else the item's unit. */
  unit: z.enum(['box', 'piece']).optional(),
});

export const saveDraftSchema = z.strictObject({
  lines: z
    .array(line)
    .max(500)
    // The same product twice is added up, which boxes and pieces cannot be.
    .refine(
      (l) => l.every((x) => l.find((y) => y.productId === x.productId)!.unit === x.unit),
      'One product is either by the box or by the piece.',
    ),
  deliveryDate: isoDate.nullable().optional(),
});
export type SaveDraftInput = z.infer<typeof saveDraftSchema>;

/** How many days of sales the next orders should last. */
export const suggestedQuery = z.strictObject({
  cover: z.coerce.number().int().min(1).max(90).default(14),
});

export const closeDraftSchema = z.strictObject({
  reason: z.enum(['discarded', 'placed']).default('discarded'),
});
export type CloseDraftInput = z.infer<typeof closeDraftSchema>;

export type DraftLine = z.infer<typeof line>;
