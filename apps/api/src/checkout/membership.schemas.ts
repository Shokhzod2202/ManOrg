import { z } from 'zod';
import { MEMBERSHIP_MAX_DAYS } from './membership';

/** What the client saw when they tapped; anything else now is refused, never charged. */
export const joinMembershipSchema = z.strictObject({
  price: z.number().int().min(0),
  days: z.number().int().min(1),
  discount: z.number().min(0),
});
export type JoinMembershipInput = z.infer<typeof joinMembershipSchema>;

export const giveMembershipSchema = z.strictObject({
  days: z.number().int().min(1).max(MEMBERSHIP_MAX_DAYS),
  reason: z.string().trim().min(1, 'Say why.').max(200),
});
export type GiveMembershipInput = z.infer<typeof giveMembershipSchema>;

export const endMembershipSchema = z.strictObject({
  reason: z.string().trim().min(1, 'Say why.').max(200),
});
export type EndMembershipInput = z.infer<typeof endMembershipSchema>;
