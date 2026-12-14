import { z } from 'zod';
import { isoDate } from '../common/time';
import { NAME_LEVELS } from './bank-sms.match';
import { BANKS } from './bank-sms.parse';

export const bankSmsSettingsSchema = z.strictObject({
  bank: z.enum(BANKS),
  enabled: z.boolean(),
  /** Omitted keeps the level already saved. The screen always sends it. */
  nameLevel: z.enum(NAME_LEVELS).optional(),
});
export type BankSmsSettingsInput = z.infer<typeof bankSmsSettingsSchema>;

/** A real calendar day: 2026-02-30 is refused, not rolled into March. */
const calendarDay = isoDate.refine((d) => {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}, 'Use a real date.');

/**
 * Decided 2026-12-13 (owner, issue #51): More → Transfer History reads one Seoul day of real
 * deposits at a time, newest first, a page at a time.
 */
export const bankSmsHistoryQuerySchema = z.strictObject({
  date: calendarDay.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.uuid().optional(),
});
export type BankSmsHistoryQuery = z.infer<typeof bankSmsHistoryQuerySchema>;

/** JSON a forwarder may POST. Extra keys are ignored; one of these carries the message. */
export const bankSmsJsonSchema = z.object({
  text: z.string().max(8000).optional(),
  body: z.string().max(8000).optional(),
  message: z.string().max(8000).optional(),
  content: z.string().max(8000).optional(),
  sms: z.string().max(8000).optional(),
  msg: z.string().max(8000).optional(),
  notification: z.string().max(8000).optional(),
});

const TEXT_KEYS = ['text', 'body', 'message', 'content', 'sms', 'msg', 'notification'] as const;

export function textFromJson(value: z.infer<typeof bankSmsJsonSchema>): string | null {
  for (const key of TEXT_KEYS) {
    const v = value[key]?.trim();
    if (v) return value[key] ?? null;
  }
  return null;
}
