import { z } from 'zod';

/**
 * Decided 2026-12-10 (owner): the choices smart defaults learn. Each key is one choice on one
 * screen with the values it may take; anything else is refused, so nothing but these choices is
 * ever stored. A value becomes the default once it was picked at least LEARN_AFTER times and more
 * often than any other value.
 */
export const HABITS = {
  'reports.view': ['day', 'hour', 'month', 'product'],
  'reports.range': ['7', '30', 'month', '12m'],
  // Decided 2026-12-30: how products are ordered in the sales report.
  'reports.order': ['sales', 'profit', 'margin', 'slow'],
  'stock.cover': ['7', '14', '28'],
  // Owner, 2027-01-01: how far back Stock Statistics looks.
  'stock.history': ['7', '30', '90'],
  // Decided 2026-12-30: how many days a distributor compares, and what comes first.
  'trends.days': ['7', '30', '90'],
  'trends.order': ['most', 'fell'],
  // Decided 2026-12-11 (owner): how the distributor's pick list is copied.
  'pick.copy': ['code', 'barcode', 'full'],
  // Decided 2026-12-26 (owner): the store's shift calendar, as in the Bakery app.
  'shifts.span': ['day', 'week', 'month'],
  // Decided 2026-12-29 (issue 167): how the store pays its Manual suppliers.
  'supplier.paidBy': ['transfer', 'cash', 'card', 'other'],
  // The dates tax invoices are compared over; a VAT period is half a year.
  'taxInvoices.period': ['quarter', 'half', 'year'],
} as const satisfies Record<string, readonly string[]>;

export type HabitKey = keyof typeof HABITS;
export const LEARN_AFTER = 2;

const keys = Object.keys(HABITS) as [HabitKey, ...HabitKey[]];

export const recordHabitSchema = z
  .strictObject({ key: z.enum(keys), value: z.string().max(40) })
  .refine((v) => (HABITS[v.key] as readonly string[]).includes(v.value), {
    message: 'Not a choice this screen has.',
    path: ['value'],
  });
export type RecordHabitInput = z.infer<typeof recordHabitSchema>;

/** The learned value: the most picked one (the latest wins a tie), once picked often enough. */
export function learned(counts: Record<string, number>, lastValue: string): string | null {
  let best: string | null = null;
  let most = 0;
  for (const [v, n] of Object.entries(counts)) {
    if (n > most || (n === most && v === lastValue)) {
      best = v;
      most = n;
    }
  }
  return most >= LEARN_AFTER ? best : null;
}

/** Decided 2026-12-10 (owner, SDD-5, SDD-6): days a deleted choice can be restored. */
export const RESTORE_DAYS = 30;

/** One learned choice, or all of them. */
const scope = z.union([z.literal('all'), z.enum(keys)]);

/**
 * Decided 2026-12-10 (owner, SDD-4): deleting everything takes the word DELETE and the
 * password, checked on the server; deleted items can be restored for 30 days.
 */
export const deleteHabitsSchema = z.strictObject({
  scope,
  confirm: z.literal('DELETE', { message: 'Type DELETE to confirm.' }),
  password: z.string().min(1, 'Enter your password.').max(200),
});
export type DeleteHabitsInput = z.infer<typeof deleteHabitsSchema>;

/** SDD-2: forgetting one wrong guess stays small; it goes to Recently deleted. */
export const forgetHabitSchema = z.strictObject({ key: z.enum(keys) });
export const restoreHabitsSchema = z.strictObject({ scope });
export type RestoreHabitsInput = z.infer<typeof restoreHabitsSchema>;
