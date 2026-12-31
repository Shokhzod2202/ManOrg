import { z } from 'zod';

export const settlePayLaterSchema = z
  .strictObject({
    /** paid: the money came another way. returned: the items came back, nothing is owed. */
    result: z.enum(['paid', 'returned']),
    note: z.string().trim().min(1).max(300).optional(),
  })
  .refine((v) => v.result !== 'returned' || !!v.note, {
    message: 'Say what happened.',
    path: ['note'],
  });
export type SettlePayLaterInput = z.infer<typeof settlePayLaterSchema>;
