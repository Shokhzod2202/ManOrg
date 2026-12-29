import { z } from 'zod';

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'Enter a valid email address.' }))
  .refine((v) => v.length <= 254, 'Email is too long.');

/** Decided 2026-12-28 (owner): 8 characters are enough, in every app (was 10). */
export const password = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(200, 'Use at most 200 characters.');

export const personName = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(100, 'Use at most 100 characters.');

export const registerSchema = z.strictObject({ name: personName, email, password });
export const loginSchema = z.strictObject({ email, password: z.string().min(1).max(200) });
export const refreshSchema = z.strictObject({ refreshToken: z.string().min(10).max(500) });

/**
 * Decided 2026-12-13: sign-in inside the Telegram Mini App. `initData` is Telegram's signed launch
 * string, passed through unchanged; `userId` picks one of several connected accounts.
 */
export const telegramSignInSchema = z.strictObject({
  initData: z.string().min(1).max(4096),
  userId: z.uuid().optional(),
});

/** Decided 2026-12-29 (issue 140): the one-time code from the other app. */
export const handoffSchema = z.strictObject({ code: z.string().min(20).max(200) });

export type HandoffInput = z.infer<typeof handoffSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type TelegramSignInInput = z.infer<typeof telegramSignInSchema>;

/** Decided 2026-11-29: "Forgot password". */
export const passwordResetRequestSchema = z.strictObject({ email });
export const passwordResetConfirmSchema = z.strictObject({
  token: z.string().min(20).max(200),
  password,
});
export type PasswordResetRequestInput = z.infer<typeof passwordResetRequestSchema>;
export type PasswordResetConfirmInput = z.infer<typeof passwordResetConfirmSchema>;
