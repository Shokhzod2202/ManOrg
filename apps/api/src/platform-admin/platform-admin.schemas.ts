import { z } from 'zod';
import { paginationSchema } from '../common/pagination';

/** System admin lists (store platform M0). Search by name or email, optionally by org type. */
export const listOrganizationsSchema = paginationSchema.extend({
  q: z.string().trim().max(120).default(''),
  type: z.enum(['provider', 'contractor', 'distributor']).optional(),
  /** Decided 2026-12-11 (owner): filter by state; deleted ones can be restored. */
  status: z.enum(['active', 'suspended', 'deleted']).optional(),
});

export const listUsersSchema = paginationSchema.extend({
  q: z.string().trim().max(254).default(''),
});

export const listAccessLogSchema = paginationSchema.extend({
  organization_id: z.uuid().optional(),
});

export type ListOrganizationsInput = z.infer<typeof listOrganizationsSchema>;
export type ListUsersInput = z.infer<typeof listUsersSchema>;
export type ListAccessLogInput = z.infer<typeof listAccessLogSchema>;

/** Store platform M5: plans, subscriptions and support actions. */
export const upsertPlanSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  priceMonthly: z.number().int().min(0).max(100_000_000),
  features: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  active: z.boolean().default(true),
});

export const setSubscriptionSchema = z.strictObject({
  planCode: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{2,30}$/),
  status: z.enum(['trial', 'active', 'past_due', 'cancelled']),
  trialEndsAt: z.iso.datetime().nullable().optional(),
  currentPeriodEnd: z.iso.datetime().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export const suspendSchema = z.strictObject({
  suspended: z.boolean(),
  reason: z.string().trim().min(1, 'Say why.').max(300),
});

export const transferOwnerSchema = z.strictObject({ userId: z.uuid() });

const audienceSchema = z.strictObject({
  orgTypes: z
    .array(z.enum(['provider', 'contractor', 'distributor']))
    .max(3)
    .optional(),
  roles: z
    .array(z.enum(['admin', 'employee']))
    .max(2)
    .optional(),
  ownersOnly: z.boolean().optional(),
  organizationIds: z.array(z.uuid()).max(500).optional(),
});

const announcementFields = {
  kind: z.enum(['notice', 'ad']),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
  linkUrl: z
    .url({ protocol: /^https$/ })
    .max(500)
    .nullable(),
  audience: audienceSchema,
  channels: z
    .array(z.enum(['in_app', 'push', 'telegram']))
    .min(1)
    .max(3)
    .refine((c) => c.includes('in_app'), 'In-app is always included.'),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime().nullable(),
};

export const createAnnouncementSchema = z.strictObject({
  ...announcementFields,
  linkUrl: announcementFields.linkUrl.optional(),
  audience: audienceSchema.default({}),
  channels: announcementFields.channels.default(['in_app']),
  startsAt: announcementFields.startsAt.optional(),
  endsAt: announcementFields.endsAt.optional(),
});

export const updateAnnouncementSchema = z
  .strictObject({
    ...announcementFields,
    status: z.enum(['draft', 'published', 'withdrawn']),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export type UpsertPlanInput = z.infer<typeof upsertPlanSchema>;
export type SetSubscriptionInput = z.infer<typeof setSubscriptionSchema>;
export type SuspendInput = z.infer<typeof suspendSchema>;
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>;
export type Audience = z.infer<typeof audienceSchema>;

/** Decided 2026-12-11 (owner): the system admin sees clients (shoppers) and their stores. */
export const listClientsSchema = paginationSchema.extend({
  q: z.string().trim().max(120).default(''),
});
export type ListClientsInput = z.infer<typeof listClientsSchema>;

/** Decided 2026-12-11 (owner): restoring a deleted organization, at any time, with a reason. */
export const restoreOrganizationSchema = z.strictObject({
  reason: z.string().trim().min(1, 'Say why.').max(300),
});

/**
 * Decided 2026-12-11 (owner): give an account access to an organization after checking who
 * they are, e.g. an owner who lost access. The reason says what was checked.
 */
export const grantAccessSchema = z.strictObject({
  userId: z.uuid(),
  role: z.enum(['admin', 'employee']),
  reason: z.string().trim().min(1, 'Say what you checked.').max(300),
});
export type GrantAccessInput = z.infer<typeof grantAccessSchema>;
