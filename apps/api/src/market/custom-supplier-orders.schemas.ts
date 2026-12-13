import { z } from 'zod';
import { isoDate } from '../common/time';

/** Decided 2026-12-13 (owner): orders a store places with its own custom suppliers. */

const lines = z
  .array(
    z.strictObject({
      itemId: z.uuid(),
      quantity: z.number().int().min(1).max(100_000),
    }),
  )
  .min(1, 'Add at least one item.')
  .max(500)
  .refine((l) => new Set(l.map((x) => x.itemId)).size === l.length, 'Each item only once.');

const note = z.string().trim().max(500).nullable();

export const placeCustomOrderSchema = z.strictObject({
  pickupOn: isoDate,
  note: note.optional(),
  lines,
});

export const updateCustomOrderSchema = z
  .strictObject({ pickupOn: isoDate, note, lines, cancelled: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export type PlaceCustomOrderInput = z.infer<typeof placeCustomOrderSchema>;
export type UpdateCustomOrderInput = z.infer<typeof updateCustomOrderSchema>;
