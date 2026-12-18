import { z } from 'zod';

/** A notice the speaker reads between payments, in the language it is written in. */
export const speakerNoticeSchema = z.strictObject({
  text: z.string().trim().min(1, 'Write the notice.').max(300),
  locale: z.enum(['en', 'ko', 'uz', 'ru']),
});
export type SpeakerNotice = z.infer<typeof speakerNoticeSchema>;

export const speakerNoticesSchema = z.strictObject({
  notices: z.array(speakerNoticeSchema).max(10),
  noticeMinutes: z.number().int().min(1).max(240),
  /** The version read with the notices; 0 when the store has none yet. */
  version: z.number().int().min(0),
});
export type SpeakerNoticesInput = z.infer<typeof speakerNoticesSchema>;

export const speakerTransfersQuerySchema = z.strictObject({
  after: z.iso.datetime().optional(),
});
export type SpeakerTransfersQuery = z.infer<typeof speakerTransfersQuerySchema>;
