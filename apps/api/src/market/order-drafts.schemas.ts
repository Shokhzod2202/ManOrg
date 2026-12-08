import { z } from 'zod';
import { isoDate } from '../common/time';

/** Decided 2026-12-08 (owner): the truck's saved orders. */
const line = z.strictObject({
  productId: z.uuid(),
  quantity: z.number().int().min(1).max(100_000),
  /** What the person saw, for the truck list only; placing the order prices it again. */
  name: z.string().trim().min(1).max(200),
  unitPrice: z.number().int().min(0).max(1_000_000_000).nullable(),
});

export const saveDraftSchema = z.strictObject({
  lines: z.array(line).max(500),
  deliveryDate: isoDate.nullable().optional(),
});
export type SaveDraftInput = z.infer<typeof saveDraftSchema>;

export const closeDraftSchema = z.strictObject({
  reason: z.enum(['discarded', 'placed']).default('discarded'),
});
export type CloseDraftInput = z.infer<typeof closeDraftSchema>;

export type DraftLine = z.infer<typeof line>;
