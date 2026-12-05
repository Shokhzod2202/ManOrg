import { z } from 'zod';
import { isoDate } from '../common/time';

/** Store platform M4: operation manuals and expenses. */
const step = z.strictObject({
  id: z.string().trim().min(1).max(40),
  title: z.string().trim().max(120).default(''),
  text: z.string().trim().max(4000),
  timerSeconds: z.number().int().min(1).max(86_400).optional(),
});

const manualFields = {
  title: z.string().trim().min(1, 'Enter a title.').max(120),
  description: z.string().trim().max(4000),
  category: z.string().trim().max(60).nullable(),
  rules: z.array(z.string().trim().min(1).max(300)).max(50),
  steps: z.array(step).max(100),
};

export const createManualSchema = z.strictObject({
  ...manualFields,
  description: manualFields.description.default(''),
  category: manualFields.category.optional(),
  rules: manualFields.rules.default([]),
  steps: manualFields.steps.default([]),
});

export const updateManualSchema = z
  .strictObject({ ...manualFields, archived: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export const listManualsSchema = z.object({
  q: z.string().trim().max(120).default(''),
  archived: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

const expenseFields = {
  spentOn: isoDate,
  category: z.string().trim().min(1, 'Choose a category.').max(60),
  description: z.string().trim().max(500),
  amount: z.number().int().min(1).max(10_000_000_000),
  paidTo: z.string().trim().max(120).nullable(),
};

export const createExpenseSchema = z.strictObject({
  ...expenseFields,
  description: expenseFields.description.default(''),
  paidTo: expenseFields.paidTo.optional(),
});

export const updateExpenseSchema = z
  .strictObject({ ...expenseFields, voided: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.');

export const listExpensesSchema = z
  .object({ from: isoDate, to: isoDate, category: z.string().trim().max(60).optional() })
  .refine((v) => v.from <= v.to, { message: 'from must be on or before to.', path: ['to'] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, {
    message: 'Ask for at most a year at a time.',
    path: ['to'],
  });

export type CreateManualInput = z.infer<typeof createManualSchema>;
export type UpdateManualInput = z.infer<typeof updateManualSchema>;
export type ListManualsInput = z.infer<typeof listManualsSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ListExpensesInput = z.infer<typeof listExpensesSchema>;
