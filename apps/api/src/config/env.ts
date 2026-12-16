import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

loadEnv({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });

const KNOWN_SECRETS = new Set([
  'ci-access-secret-not-used-outside-ci',
  'ci-refresh-secret-not-used-outside-ci',
  'test-access-secret-0123456789abcdef',
  'test-refresh-secret-0123456789abcdef',
]);

const DEV_DATABASE_MARKERS = ['manorg_app_dev', 'manorg_owner_dev', 'postgres_dev', 'Password123!'];

/** Compose passes an unset `${VAR:-}` as an empty string: for the store bot that means unset. */
const unsetIfEmpty = <T extends z.ZodTypeAny>(t: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), t);

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3001),
    DATABASE_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
    JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Requests per minute per client on the sign-in endpoints (spec section 12). */
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
    APP_TIMEZONE_DEFAULT: z.string().default('Asia/Seoul'),
    /** `local` keeps files on disk (development, tests); `s3` uses an S3-compatible bucket. */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default(path.resolve(__dirname, '../../../../.storage')),
    STORAGE_BUCKET: z.string().optional(),
    STORAGE_ENDPOINT: z.string().optional(),
    STORAGE_REGION: z.string().default('ap-northeast-2'),
    STORAGE_KEY: z.string().optional(),
    STORAGE_SECRET: z.string().optional(),
    /** Public base URL of the API, used in signed file links served by the local driver. */
    PUBLIC_API_URL: z.string().default('http://localhost:3001'),
    SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(300),
    /** Redis for scheduled jobs (BullMQ). */
    REDIS_URL: z.string().default('redis://localhost:6379'),
    /** `true` on the API instances that should run scheduled jobs; any number may, each job runs once. */
    JOBS_ENABLED: z.enum(['true', 'false']).default('false'),
    /**
     * Decided 2026-12-14: `true` makes the missing small product pictures after startup, without
     * blocking the API. Off unless set. The same work is `pnpm --filter @manorg/api product-thumbs:backfill`.
     */
    PRODUCT_THUMB_BACKFILL: z.enum(['true', 'false']).default('false'),
    /** Queue name; separate names keep test runs apart from a running server. */
    JOBS_QUEUE: z.string().default('manorg-jobs'),
    /** AI bot (spec section 10): the model sits behind a provider interface (open question 12). */
    LLM_PROVIDER: z.enum(['', 'anthropic', 'xai']).default(''),
    /** A secret: only in the server environment. For anthropic, ANTHROPIC_API_KEY also works. */
    LLM_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().optional(),
    /** Optional: a gateway in front of the provider's API (also used by local checks). */
    LLM_BASE_URL: z.string().optional(),
    LLM_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('high'),
    /** Decided 2026-11-29: requests a minute for each outside bot's API key. */
    AGENT_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(120),
    BOT_MESSAGES_PER_MINUTE: z.coerce.number().int().positive().default(10),
    BOT_MONTHLY_TOKEN_BUDGET: z.coerce.number().int().positive().default(2_000_000),
    BOT_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
    /** Phone push through Expo's push service (FCM and APNs behind it). */
    EXPO_PUSH_URL: z.string().default('https://exp.host/--/api/v2/push/send'),
    /** Optional: required when "enhanced push security" is on in the Expo project. A secret. */
    EXPO_ACCESS_TOKEN: z.string().optional(),
    /** Telegram bot (decided 2026-11-13). A secret: only in the server's environment, never in git. */
    TELEGRAM_BOT_USERNAME: z.string().default('haydar_inc_bot'),
    TELEGRAM_API_URL: z.string().default('https://api.telegram.org'),
    /** `true` to fetch updates by long polling (development, or no public URL). */
    TELEGRAM_POLLING: z.enum(['true', 'false']).default('false'),
    /** The web app, for links in bot messages. */
    WEB_APP_URL: z.string().default('http://localhost:3000'),
    /**
     * Decided 2026-12-08 (MCP connector): the public site that serves /mcp and the OAuth pages, such
     * as https://haydar.store. Not set: taken from the request (the web server's forwarded host).
     */
    MCP_PUBLIC_URL: z.string().url().optional(),
    TELEGRAM_BOT_TOKEN: z.string().optional(),
    TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
    TELEGRAM_BOOTSTRAP_ADMIN_IDS: z.string().optional(),
    TELEGRAM_BOOTSTRAP_ORG_NAME: z.string().trim().min(1).max(120).default('Shohona Bakery'),
    TELEGRAM_BOOTSTRAP_TIMEZONE: z.string().optional(),
    TELEGRAM_WEBAPP_URL: z.string().optional(),
    TELEGRAM_INIT_DATA_MAX_AGE_SECONDS: z.coerce.number().int().positive().max(86_400).default(900),
    TELEGRAM_API_BASE: z.string().default('https://api.telegram.org'),
    /**
     * Decided 2026-12-10 (Shokhzod): a second bot, @Haydar_store_bot, sends store, distributor and
     * client notices. Optional: without a token everything stays on the bakery bot. The token and
     * webhook secret are secrets; set both (or the token alone with TELEGRAM_POLLING=true).
     */
    TELEGRAM_STORE_BOT_TOKEN: unsetIfEmpty(z.string().optional()),
    TELEGRAM_STORE_BOT_USERNAME: unsetIfEmpty(z.string().default('Haydar_store_bot')),
    TELEGRAM_STORE_WEBHOOK_SECRET: unsetIfEmpty(z.string().min(16).optional()),
    /**
     * `true`: a store notice for someone not connected to the store bot goes to their bakery-bot
     * chat instead (to bridge the move). Off by default: it waits, and is skipped after a day.
     */
    STORE_NOTICES_FALLBACK_TO_BAKERY_BOT: unsetIfEmpty(z.enum(['true', 'false']).default('false')),
    /** The store app (stores and distributors) and the client app, for the store bot's buttons. */
    STORE_APP_URL: unsetIfEmpty(z.string().default('https://haydar.store/store')),
    CLIENT_APP_URL: unsetIfEmpty(z.string().default('https://haydar.store/client')),
    /**
     * Decided 2026-11-29: email (password reset links). An SMTP URL such as
     * smtps://user:password@smtp.example.com:465. Not set: emails are written to the API log.
     */
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default('Haydar Systems <no-reply@haydar.local>'),
    /**
     * Optional key that encrypts bank-sms webhook secrets at rest. When unset, the access-token
     * secret is used. Rotating that secret without this key makes saved webhook secrets unreadable
     * until the store regenerates one. A secret: never log it.
     */
    BANK_SMS_ENCRYPTION_KEY: unsetIfEmpty(z.string().min(16).optional()),
    /**
     * Decided 2026-12-16 (owner): the business address sets the store's place on the map (workplace
     * reminders, Start shift, HayPay). A Kakao Developers REST API key. A secret: never log it.
     * Not set: addresses are saved but not placed, and the device-location button still works.
     */
    KAKAO_REST_API_KEY: unsetIfEmpty(z.string().optional()),
    KAKAO_LOCAL_API_URL: unsetIfEmpty(z.string().default('https://dapi.kakao.com')),
    /** Deposit messages a minute, per address and per store, on the public bank-sms webhook. */
    BANK_SMS_PER_MINUTE: z.coerce.number().int().positive().max(600).default(30),
  })
  .superRefine((data, ctx) => {
    const adminIds = readAdminIds(data.TELEGRAM_BOOTSTRAP_ADMIN_IDS);
    if (!adminIds.ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_BOOTSTRAP_ADMIN_IDS'],
        message: 'must be a comma-separated list of positive Telegram user ids',
      });
    }
    if (data.TELEGRAM_BOOTSTRAP_TIMEZONE && !isTimeZone(data.TELEGRAM_BOOTSTRAP_TIMEZONE)) {
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_BOOTSTRAP_TIMEZONE'],
        message: 'must be an IANA time zone',
      });
    }
    // The store bot's settings come together: a secret without a token, or a token that can
    // receive nothing (no secret for a webhook and no polling), is a mistake.
    if (data.TELEGRAM_STORE_WEBHOOK_SECRET && !data.TELEGRAM_STORE_BOT_TOKEN)
      ctx.addIssue({ code: 'custom', path: ['TELEGRAM_STORE_BOT_TOKEN'], message: 'required' });
    if (
      data.TELEGRAM_STORE_BOT_TOKEN &&
      !data.TELEGRAM_STORE_WEBHOOK_SECRET &&
      data.TELEGRAM_POLLING !== 'true'
    )
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_STORE_WEBHOOK_SECRET'],
        message: 'required',
      });
    if (data.NODE_ENV !== 'production') return;

    const weakSecret = (name: string, value: string) => {
      if (value.length < 32 || KNOWN_SECRETS.has(value)) {
        ctx.addIssue({
          code: 'custom',
          path: [name],
          message: 'must be a unique secret of at least 32 characters',
        });
      }
    };
    weakSecret('JWT_ACCESS_SECRET', data.JWT_ACCESS_SECRET);
    weakSecret('JWT_REFRESH_SECRET', data.JWT_REFRESH_SECRET);
    if (data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'must be different from JWT_ACCESS_SECRET',
      });
    }
    if (DEV_DATABASE_MARKERS.some((marker) => data.DATABASE_URL.includes(marker))) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'must not use a development password',
      });
    }
    const token = blankToUndefined(data.TELEGRAM_BOT_TOKEN);
    if (!token || !/^[0-9]{6,}:[A-Za-z0-9_-]{30,}$/.test(token)) {
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_BOT_TOKEN'],
        message: 'must be a Telegram bot token',
      });
    }
    const webhookSecret = blankToUndefined(data.TELEGRAM_WEBHOOK_SECRET);
    if (!webhookSecret || webhookSecret.length < 32 || KNOWN_SECRETS.has(webhookSecret)) {
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_WEBHOOK_SECRET'],
        message: 'must be a unique secret of at least 32 characters',
      });
    }
    if (!adminIds.ok || adminIds.ids.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_BOOTSTRAP_ADMIN_IDS'],
        message: 'must list the Telegram user ids that may become the bakery admin',
      });
    }
    const webAppUrl = blankToUndefined(data.TELEGRAM_WEBAPP_URL);
    if (!webAppUrl || !webAppUrl.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_WEBAPP_URL'],
        message: 'must be the https URL of the Mini App',
      });
    }
    if (!data.TELEGRAM_API_BASE.startsWith('https://')) {
      ctx.addIssue({
        code: 'custom',
        path: ['TELEGRAM_API_BASE'],
        message: 'must be https',
      });
    }
  })
  .transform((data) => {
    const adminIds = readAdminIds(data.TELEGRAM_BOOTSTRAP_ADMIN_IDS);
    const timezone = blankToUndefined(data.TELEGRAM_BOOTSTRAP_TIMEZONE);
    return {
      ...data,
      TELEGRAM_BOT_TOKEN: blankToUndefined(data.TELEGRAM_BOT_TOKEN),
      TELEGRAM_WEBHOOK_SECRET: blankToUndefined(data.TELEGRAM_WEBHOOK_SECRET),
      TELEGRAM_WEBAPP_URL: blankToUndefined(data.TELEGRAM_WEBAPP_URL),
      SMTP_URL: blankToUndefined(data.SMTP_URL),
      bootstrapAdminIds: adminIds.ok ? adminIds.ids : [],
      bootstrapTimeZone: timezone && isTimeZone(timezone) ? timezone : data.APP_TIMEZONE_DEFAULT,
    };
  });

export type Env = z.output<typeof schema>;

let cached: Env | undefined;

function blankToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function readAdminIds(
  raw: string | undefined,
): { ok: true; ids: bigint[] } | { ok: false; ids: [] } {
  const trimmed = raw?.trim();
  if (!trimmed) return { ok: true, ids: [] };
  const ids: bigint[] = [];
  const seen = new Set<string>();
  for (const part of trimmed.split(',')) {
    const value = part.trim();
    if (!/^[1-9][0-9]{0,18}$/.test(value)) return { ok: false, ids: [] };
    if (seen.has(value)) continue;
    seen.add(value);
    ids.push(BigInt(value));
  }
  return { ok: true, ids };
}

/** Validated environment. Throws at startup with the names of missing variables, never values. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const names = parsed.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Invalid environment: ${names}`);
  }
  return parsed.data;
}

/** Validated environment. Throws at startup with the names of missing variables, never values. */
export function env(): Env {
  if (!cached) cached = parseEnv(process.env);
  return cached;
}

/** For tests: checks a set of variables without starting the app. */
export function envIssues(vars: Record<string, string | undefined>): string[] {
  const parsed = schema.safeParse(vars);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
}

/** Tests change process.env between app instances. */
export function resetEnvCache(): void {
  cached = undefined;
}
