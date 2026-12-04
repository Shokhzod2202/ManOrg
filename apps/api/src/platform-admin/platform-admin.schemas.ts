import { z } from 'zod';
import { paginationSchema } from '../common/pagination';

/** System admin lists (store platform M0). Search by name or email, optionally by org type. */
export const listOrganizationsSchema = paginationSchema.extend({
  q: z.string().trim().max(120).default(''),
  type: z.enum(['provider', 'contractor', 'distributor']).optional(),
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
