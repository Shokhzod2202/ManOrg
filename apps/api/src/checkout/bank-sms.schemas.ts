import { z } from 'zod';
import { NAME_LEVELS } from './bank-sms.match';
import { BANKS } from './bank-sms.parse';

export const bankSmsSettingsSchema = z.strictObject({
  bank: z.enum(BANKS),
  enabled: z.boolean(),
  /** Omitted keeps the level already saved. The screen always sends it. */
  nameLevel: z.enum(NAME_LEVELS).optional(),
});
export type BankSmsSettingsInput = z.infer<typeof bankSmsSettingsSchema>;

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
