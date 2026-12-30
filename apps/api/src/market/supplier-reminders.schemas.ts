import { z } from 'zod';
import { hhmm } from '../common/time';

const dayOfMonth = z.number().int().min(1).max(31);

/** All of a supplier's reminders are saved together; `version` 0 is the first save. */
export const saveSupplierRemindersSchema = z
  .strictObject({
    version: z.number().int().min(0),
    time: hhmm,
    order: z.strictObject({
      on: z.boolean(),
      weekdays: z.array(z.number().int().min(0).max(6)).max(7),
    }),
    pay: z.strictObject({ on: z.boolean(), day: dayOfMonth }),
    taxInvoice: z.strictObject({ on: z.boolean(), day: dayOfMonth }),
  })
  .refine((v) => !v.order.on || v.order.weekdays.length > 0, {
    message: 'Choose at least one day, or switch it off.',
    path: ['order', 'weekdays'],
  });
export type SaveSupplierRemindersInput = z.infer<typeof saveSupplierRemindersSchema>;
export const supplierKind = z.enum(['manual', 'connected']);
export type SupplierKind = z.infer<typeof supplierKind>;
