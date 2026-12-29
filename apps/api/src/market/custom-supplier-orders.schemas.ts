import { z } from 'zod';
import { isoDate } from '../common/time';

/** Decided 2026-12-13 (owner): orders a store places with its own custom suppliers. */

const lines = z
  .array(
    z.strictObject({
      itemId: z.uuid(),
      quantity: z.number().int().min(1).max(100_000),
      /** Decided 2026-12-29 (issue 163): left out, the order's own unit, else the item's. */
      unit: z.enum(['box', 'piece']).optional(),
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

/**
 * Decided 2026-12-13 (owner): what the supplier may change on the order link, all optional: how
 * many they have of an item (null: as ordered), that they have none, and their price (null: none).
 */
export const supplierOrderSchema = z
  .strictObject({
    note,
    lines: z
      .array(
        z
          .strictObject({
            id: z.uuid(),
            quantity: z.number().int().min(0).max(100_000).nullable(),
            outOfStock: z.boolean(),
            price: z.number().int().min(0).max(100_000_000).nullable(),
          })
          .partial({ quantity: true, outOfStock: true, price: true }),
      )
      .max(500)
      .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'Each line only once.'),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

/**
 * Decided 2026-12-14 (owner): the store corrects a Manual supplier's invoice itself, with no
 * request to the supplier. Per line: how many came (in the line's unit), that none came, and the
 * price (null: back to the store's own price).
 */
export const correctCustomOrderSchema = z.strictObject({
  lines: z
    .array(
      z
        .strictObject({
          id: z.uuid(),
          quantity: z.number().int().min(0).max(100_000),
          outOfStock: z.boolean(),
          price: z.number().int().min(0).max(100_000_000).nullable(),
        })
        .partial({ quantity: true, outOfStock: true, price: true }),
    )
    .min(1, 'Change at least one line.')
    .max(500)
    .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'Each line only once.'),
});

/**
 * Decided 2026-12-13 (owner): taking an order into stock when the goods arrive. Each line defaults
 * to what is coming (the supplier's quantity, none when out of stock) in pieces; the store can
 * change how many pieces came and add an expiry date or lot code. 0 skips a line.
 */
export const receiveCustomOrderSchema = z.strictObject({
  locationId: z.uuid().optional(),
  lines: z
    .array(
      z.strictObject({
        id: z.uuid(),
        pieces: z.number().int().min(0).max(1_000_000).optional(),
        expiresOn: isoDate.optional(),
        lotCode: z.string().trim().max(64).optional(),
      }),
    )
    .max(500)
    .refine((l) => new Set(l.map((x) => x.id)).size === l.length, 'Each line only once.')
    .default([]),
});

export type PlaceCustomOrderInput = z.infer<typeof placeCustomOrderSchema>;
export type UpdateCustomOrderInput = z.infer<typeof updateCustomOrderSchema>;
export type SupplierOrderInput = z.infer<typeof supplierOrderSchema>;
export type CorrectCustomOrderInput = z.infer<typeof correctCustomOrderSchema>;
export type ReceiveCustomOrderInput = z.infer<typeof receiveCustomOrderSchema>;
