import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Decided 2026-12-13 (owner): sign-in inside the Telegram Mini App. Telegram hands the page
 * `initData`, a query string signed with the bot's token; this checks it the way Telegram's
 * "Validating data received via the Mini App" says. Nothing in it is trusted unless the check
 * passes: the page's `initDataUnsafe` and anything else the browser sends are never read.
 */

/** How long a Mini App launch may be used to sign in (seconds since Telegram signed it). */
export const INIT_DATA_MAX_AGE_SECONDS = 10 * 60;
/** Allowed clock difference for an auth_date slightly in the future. */
const FUTURE_SKEW_SECONDS = 60;

export interface VerifiedLaunch {
  /** The Telegram user id; for a private chat with a bot it is also the chat id. */
  telegramUserId: bigint;
  /** When Telegram signed the launch, in seconds since 1970. */
  authDate: number;
}

/**
 * Returns the launch's Telegram user when `initData` is signed with `botToken` and fresh, else
 * null. `now` is in milliseconds.
 */
export function verifyInitData(
  initData: string,
  botToken: string,
  now: number = Date.now(),
  maxAgeSeconds: number = INIT_DATA_MAX_AGE_SECONDS,
): VerifiedLaunch | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return null;
  }
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;

  // Every field but hash, sorted by key, as key=value lines. A repeated key is refused rather
  // than guessed at.
  const entries: [string, string][] = [];
  const seen = new Set<string>();
  for (const [key, value] of params) {
    if (seen.has(key)) return null;
    seen.add(key);
    if (key !== 'hash') entries.push([key, value]);
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheckString).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate <= 0) return null;
  const nowSeconds = Math.floor(now / 1000);
  if (authDate > nowSeconds + FUTURE_SKEW_SECONDS) return null;
  if (nowSeconds - authDate > maxAgeSeconds) return null;

  let user: unknown;
  try {
    user = JSON.parse(params.get('user') ?? '');
  } catch {
    return null;
  }
  const id = (user as { id?: unknown } | null)?.id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
  return { telegramUserId: BigInt(id), authDate };
}
