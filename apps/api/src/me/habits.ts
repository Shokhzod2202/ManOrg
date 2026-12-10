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
  'stock.cover': ['7', '14', '28'],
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
