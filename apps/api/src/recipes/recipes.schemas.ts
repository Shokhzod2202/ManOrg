import { z } from 'zod';

/** Decided 2026-11-30: a photo or video kept with a recipe or one of its steps. */
const media = z.strictObject({
  kind: z.enum(['photo', 'video']),
  key: z.string().min(10).max(200),
});

const ingredient = z.strictObject({
  /** A row from Ingredients, or none for something not tracked there. */
  ingredientId: z.uuid().nullable().default(null),
  name: z.string().trim().min(1, 'Enter the ingredient.').max(120),
  /** For one batch; empty when the amount is "to taste". */
  quantity: z.number().positive().max(1_000_000).nullable().default(null),
  unit: z.string().trim().max(20).default(''),
  note: z.string().trim().max(200).default(''),
});

const step = z.strictObject({
  /** Kept between saves so a step's place in a cook in progress stays clear. */
  id: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1, 'Give the step a short name.').max(120),
  text: z.string().trim().max(4000).default(''),
  /** A timer for the step, in seconds (up to 24 hours). */
  timerSeconds: z.number().int().min(1).max(86_400).nullable().default(null),
  /** The timer runs on its own: the cook may go on while it counts down (proofing, baking). */
  background: z.boolean().default(false),
  media: z.array(media).max(10).default([]),
});

export const recipeSchema = z.strictObject({
  productId: z.uuid(),
  title: z.string().trim().max(120).default(''),
  description: z.string().trim().max(4000).default(''),
  batchYield: z.number().int().min(1).max(100_000).nullable().default(null),
  ingredients: z.array(ingredient).max(100).default([]),
  rules: z.array(z.string().trim().min(1).max(300)).max(30).default([]),
  steps: z.array(step).max(60).default([]),
  media: z.array(media).max(20).default([]),
});
export type RecipeInput = z.infer<typeof recipeSchema>;

export const startRunSchema = z.strictObject({
  recipeId: z.uuid(),
  /** How many batches; amounts are multiplied. */
  batches: z.number().positive().max(100).default(1),
});

export const moveRunSchema = z.strictObject({ toStep: z.number().int().min(0).max(60) });

export const timerActionSchema = z.strictObject({
  timerId: z.string().min(1).max(40),
  action: z.enum(['add', 'restart', 'dismiss']),
  /** For "add": seconds more (up to an hour at a time). */
  seconds: z.number().int().min(1).max(3600).optional(),
});

export const runListSchema = z.object({
  /** Admins: everyone cooking now, not only their own. */
  all: z.enum(['true', 'false']).default('false'),
});
