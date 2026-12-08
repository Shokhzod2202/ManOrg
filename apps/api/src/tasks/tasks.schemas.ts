import { z } from 'zod';
import { won } from '../ingredients/ingredients.schemas';
import { isoDate } from '../common/time';

/**
 * TSK-1: title, who it is for, and due date. Decided 2026-11-24: a task can be for one person,
 * several people (assigneeIds), or every employee including people who join later (forAll).
 * `assigneeId` is kept for one person.
 */
const audience = {
  assigneeId: z.uuid().optional(),
  assigneeIds: z.array(z.uuid()).min(1).max(200).optional(),
  forAll: z.boolean().optional(),
};
type Audience = { assigneeId?: string; assigneeIds?: string[]; forAll?: boolean };
const oneAudience = (v: Audience, ctx: z.RefinementCtx, required: boolean) => {
  const given = [v.assigneeId !== undefined, v.assigneeIds !== undefined, v.forAll === true];
  const n = given.filter(Boolean).length;
  if (n > 1)
    ctx.addIssue({
      code: 'custom',
      path: ['assigneeIds'],
      message: 'Choose people or "For all", not both.',
    });
  if (required && n === 0)
    ctx.addIssue({ code: 'custom', path: ['assigneeIds'], message: 'Choose who the task is for.' });
};

export const createTaskSchema = z
  .strictObject({
    title: z.string().trim().min(1, 'Enter a title.').max(200),
    description: z.string().trim().max(2000).optional(),
    ...audience,
    dueDate: isoDate,
  })
  .superRefine((v, ctx) => oneAudience(v, ctx, true));

export const updateTaskSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    ...audience,
    dueDate: isoDate.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Send at least one field.')
  .superRefine((v, ctx) => oneAudience(v, ctx, false));

export const listTasksSchema = z.object({
  status: z.enum(['open', 'done']).optional(),
  type: z.enum(['general', 'ingredient_order']).optional(),
  /** Decided 2026-12-02: with status=done, the tasks finished on this day (organization time). */
  date: isoDate.optional(),
});

/** Decided 2026-12-02: work an employee did on their own, logged with a camera photo. */
export const voluntaryTaskSchema = z.strictObject({
  title: z.string().trim().min(1, 'Say what you did.').max(200),
  description: z.string().trim().max(2000).optional(),
});

/** ING-5: the ingredient, number of packs and an optional note. */
export const createIngredientOrderSchema = z.strictObject({
  ingredientId: z.uuid(),
  quantity: z.number().int().min(1, 'Order at least one pack.').max(10_000),
  note: z.string().trim().max(500).optional(),
});

/**
 * Decided 2026-12-03: the amount (and note) of an order nobody has bought yet can be changed;
 * ordering the same ingredient again means changing this order.
 */
export const updateIngredientOrderSchema = z
  .strictObject({
    quantity: z.number().int().min(1, 'Order at least one pack.').max(10_000).optional(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .refine((v) => v.quantity !== undefined || v.note !== undefined, {
    message: 'Change the amount or the note.',
  });

/**
 * Decided 2026-12-08: an admin logs the pack price paid while shopping. By default it also becomes
 * the ingredient's price from now on (a new price row; past rows are never edited).
 */
export const setIngredientOrderPriceSchema = z.strictObject({
  packPrice: won,
  fromNow: z.boolean().default(true),
});

export const listIngredientOrdersSchema = z.object({
  status: z.enum(['requested', 'fulfilled', 'checked']).optional(),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type ListTasksInput = z.infer<typeof listTasksSchema>;
export type VoluntaryTaskInput = z.infer<typeof voluntaryTaskSchema>;
export type CreateIngredientOrderInput = z.infer<typeof createIngredientOrderSchema>;
export type UpdateIngredientOrderInput = z.infer<typeof updateIngredientOrderSchema>;
export type SetIngredientOrderPriceInput = z.infer<typeof setIngredientOrderPriceSchema>;

/** Decided 2026-12-04: reactions on a done task; null takes one's reaction back. */
export const TASK_REACTIONS = ['thumbs_up', 'clap', 'heart', 'fire', 'thumbs_down'] as const;
export const taskReactionSchema = z.strictObject({
  reaction: z.enum(TASK_REACTIONS).nullable(),
});
export type TaskReactionInput = z.infer<typeof taskReactionSchema>;

/** Decided 2026-12-04: a comment on a done task. */
export const taskCommentSchema = z.strictObject({
  body: z.string().trim().min(1, 'Write a comment.').max(1000),
});
export type TaskCommentInput = z.infer<typeof taskCommentSchema>;
