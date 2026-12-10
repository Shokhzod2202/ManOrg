import { z } from 'zod';
import { isoDate } from '../common/time';

/** PRM-1: a store group's name, as the distributor writes it ("Halal marts"). */
const groupName = z.string().trim().min(1, 'Enter a name.').max(60);

export const createGroupSchema = z.strictObject({ name: groupName });
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = z
  .strictObject({ name: groupName.optional(), archived: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.archived !== undefined, {
    message: 'Change the name or archive the group.',
  });
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

/** PRM-1: the stores in a group, all at once (added and removed by the difference). */
export const groupStoresSchema = z.strictObject({
  storeIds: z.array(z.uuid()).max(1000),
});
export type GroupStoresInput = z.infer<typeof groupStoresSchema>;

/** PRM-7: the AI's set_store_groups: a group by name (made when new) and its stores. */
export const setStoreGroupSchema = z.strictObject({
  name: groupName,
  storeIds: z.array(z.uuid()).max(1000),
});
export type SetStoreGroupInput = z.infer<typeof setStoreGroupSchema>;

const audience = z.strictObject({
  allStores: z.boolean().default(false),
  publicVisitors: z.boolean().default(false),
  groupIds: z.array(z.uuid()).max(50).default([]),
  tierIds: z.array(z.uuid()).max(50).default([]),
});

const promotionFields = {
  title: z.string().trim().min(1, 'Enter a title.').max(80),
  note: z.string().trim().max(200).nullable(),
  productIds: z
    .array(z.uuid())
    .min(1, 'Choose at least one product.')
    .max(20, 'Up to 20 products.')
    .refine((v) => new Set(v).size === v.length, 'Each product once.'),
  audience,
  /** Seoul days, both included. */
  startsOn: isoDate,
  endsOn: isoDate,
};

const hasAudience = (a: z.infer<typeof audience>) =>
  a.allStores || a.publicVisitors || a.groupIds.length > 0 || a.tierIds.length > 0;

/** PRM-2: a new promotion. */
export const createPromotionSchema = z
  .strictObject({ ...promotionFields, note: promotionFields.note.default(null) })
  .refine((v) => hasAudience(v.audience), {
    message: 'Choose who sees it.',
    path: ['audience'],
  })
  .refine((v) => v.endsOn >= v.startsOn, {
    message: 'The end day is on or after the start day.',
    path: ['endsOn'],
  });
export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;

/** PRM-2: edit, pause or resume (If-Match: the version read). Ending is its own call. */
export const updatePromotionSchema = z
  .strictObject({
    title: promotionFields.title.optional(),
    note: promotionFields.note.optional(),
    productIds: promotionFields.productIds.optional(),
    audience: audience.optional(),
    startsOn: isoDate.optional(),
    endsOn: isoDate.optional(),
    status: z.enum(['active', 'paused']).optional(),
  })
  .refine((v) => !v.audience || hasAudience(v.audience), {
    message: 'Choose who sees it.',
    path: ['audience'],
  });
export type UpdatePromotionInput = z.infer<typeof updatePromotionSchema>;

/** PRM-6: a store added a promoted product from the Promoted row. */
export const promotionAddedSchema = z.strictObject({
  productId: z.uuid(),
  quantity: z.number().int().min(1).max(100_000),
});
export type PromotionAddedInput = z.infer<typeof promotionAddedSchema>;
