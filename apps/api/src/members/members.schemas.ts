import { z } from 'zod';
import { email } from '../auth/auth.schemas';
import { paginationSchema } from '../common/pagination';

export const listMembersSchema = paginationSchema.extend({
  status: z.enum(['active', 'removed']).default('active'),
  /**
   * Decided 2026-11-26: screens show the whole team at once (pickers, People, removed members),
   * so members come 100 at a time unless asked otherwise; 20 hid people past the 20th.
   * Decided 2026-12-02: up to 1000 at once; 100 hid the newest people in a large team.
   */
  limit: z.coerce.number().int().min(1).max(1000).default(1000),
});

/** ACC-7: add an existing account to the organization, typically as another admin. */
export const createMemberSchema = z.strictObject({
  email,
  role: z.enum(['admin', 'employee']),
  /** Decided 2026-12-26 (owner): a store's manager; sent with role `employee`. */
  manager: z.boolean().optional(),
});

export const updateMemberSchema = z
  .strictObject({
    role: z.enum(['admin', 'employee']).optional(),
    /** Decided 2026-12-26 (owner): make a store's staff member a manager, or staff again. */
    manager: z.boolean().optional(),
    /** Decided 2026-12-26 (owner): this person in a store punches without the location check. */
    startAnywhere: z.boolean().optional(),
    status: z.literal('removed').optional(),
    /** Decided 2026-11-26: an admin who also works shifts (punch card, shift lists, hours). */
    worksShifts: z.boolean().optional(),
    /** Decided 2026-11-29: the name shown inside this organization; empty or null clears it. */
    displayName: z.string().trim().max(100).nullable().optional(),
    /** Decided 2026-11-29: the person's title here, e.g. "Head baker"; empty or null clears it. */
    title: z.string().trim().max(60).nullable().optional(),
    /** Decided 2026-12-10 (owner): what the person does here, for choosing who handles an order. */
    workRoles: z
      .array(z.enum(['driver', 'loader', 'picker']))
      .max(3)
      .optional(),
  })
  .refine(
    (v) => Object.values(v).some((x) => x !== undefined),
    'Send role, manager, startAnywhere, status, worksShifts, displayName, title or workRoles.',
  );

/**
 * Decided 2026-11-28: take a person out of the weekly shift plan, teams, open and repeating tasks,
 * ingredient ordering and the products they log, or hand all of that to another employee.
 * Past punches, output and finished tasks never change.
 */
export const handOverSchema = z.strictObject({
  toUserId: z.uuid().nullable(),
});
export type HandOverInput = z.infer<typeof handOverSchema>;

export type ListMembersInput = z.infer<typeof listMembersSchema>;
export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

/** Decided 2026-12-10 (owner, ORG-8): ownership changes ask for the owner's password again. */
export const passwordCheckSchema = z.strictObject({
  password: z.string().min(1, 'Enter your password.').max(200),
});
export type PasswordCheckInput = z.infer<typeof passwordCheckSchema>;

/**
 * Decided 2026-12-12 (owner): Add by email on the Staff page. An email with an account is added at
 * once (as POST /members); an email without one gets an emailed invite.
 */
export const inviteMemberSchema = z.strictObject({
  email,
  role: z.enum(['admin', 'employee']),
  /** Decided 2026-12-26 (owner): joins as a store's manager; sent with role `employee`. */
  manager: z.boolean().optional(),
});
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

/** The one-time code from an emailed invite link. */
export const acceptInviteSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'This invite link is not valid.'),
});
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
