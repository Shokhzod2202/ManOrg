import { z } from 'zod';

/** Decided 2026-12-22 (owner): a store disconnects a supplier; an optional reason for the record. */
export const disconnectSupplierSchema = z.strictObject({
  reason: z.string().trim().max(300).optional(),
});
export type DisconnectSupplierInput = z.infer<typeof disconnectSupplierSchema>;

/** Decided 2026-12-22 (owner): turn a connected supplier into a Manual supplier. */
export const toManualSchema = z.strictObject({
  /** The Manual supplier's name; empty keeps the supplier's own. */
  name: z.string().trim().min(1).max(120).optional(),
});
export type ToManualInput = z.infer<typeof toManualSchema>;
