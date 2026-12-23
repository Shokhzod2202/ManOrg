import { z } from 'zod';

/** Decided 2026-12-22 (owner): a store disconnects a supplier; an optional reason for the record. */
export const disconnectSupplierSchema = z.strictObject({
  reason: z.string().trim().max(300).optional(),
});
export type DisconnectSupplierInput = z.infer<typeof disconnectSupplierSchema>;
