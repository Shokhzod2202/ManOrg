import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

/**
 * Decided 2026-12-08 (MCP connector): tokens for ChatGPT and Claude connections made with "Sign in
 * with HAYDAR". Each names its organization (like `mok_` keys), so it is looked up under that
 * organization's row-level security.
 *
 * - `moa_<org>_<connection>_<expiry>_<signature>`: an access token, good for an hour. It is signed,
 *   not stored; the connection row is still checked on every request, so revoking it stops the
 *   token at once.
 * - `mor_<org>_<secret>`: a refresh token, stored as a hash and replaced on every use.
 * - `moc_<org>_<secret>`: a one-time authorization code from the consent screen.
 */
export const ACCESS_PREFIX = 'moa_';
export const REFRESH_PREFIX = 'mor_';
export const CODE_PREFIX = 'moc_';
export const ACCESS_TTL_SECONDS = 3600;
export const REFRESH_TTL_MS = 60 * 86_400_000;
export const CODE_TTL_MS = 5 * 60_000;

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const hex = (uuid: string) => uuid.replace(/-/g, '');
export const uuidFromHex = (h: string) =>
  `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;

function signingKey(): Buffer {
  // A key of its own, derived from the access-token secret, so these tokens are never JWTs.
  return createHmac('sha256', env().JWT_ACCESS_SECRET).update('manorg-mcp-access-v1').digest();
}

function sign(payload: string): string {
  return createHmac('sha256', signingKey()).update(payload).digest('base64url');
}

export function issueAccessToken(
  organizationId: string,
  connectionId: string,
  now = Date.now(),
): { token: string; expiresIn: number } {
  const exp = Math.floor(now / 1000) + ACCESS_TTL_SECONDS;
  const payload = `${hex(organizationId)}_${hex(connectionId)}_${exp.toString(36)}`;
  return { token: `${ACCESS_PREFIX}${payload}_${sign(payload)}`, expiresIn: ACCESS_TTL_SECONDS };
}

const ACCESS = /^moa_([0-9a-f]{32})_([0-9a-f]{32})_([0-9a-z]{1,12})_([A-Za-z0-9_-]{43})$/;

export type AccessCheck =
  | { ok: true; organizationId: string; connectionId: string }
  | { ok: false; reason: 'malformed' | 'expired' };

export function verifyAccessToken(token: string, now = Date.now()): AccessCheck {
  const m = ACCESS.exec(token);
  if (!m) return { ok: false, reason: 'malformed' };
  const payload = `${m[1]}_${m[2]}_${m[3]}`;
  const given = Buffer.from(m[4]!);
  const expected = Buffer.from(sign(payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: 'malformed' };
  }
  if (parseInt(m[3]!, 36) * 1000 <= now) return { ok: false, reason: 'expired' };
  return { ok: true, organizationId: uuidFromHex(m[1]!), connectionId: uuidFromHex(m[2]!) };
}

/** A random secret token (refresh token or code) that names its organization. */
export function issueSecret(prefix: string, organizationId: string): string {
  return `${prefix}${hex(organizationId)}_${randomBytes(32).toString('base64url')}`;
}

/** The organization a refresh token or code names, or null when it is not one. */
export function secretOrganization(prefix: string, token: string): string | null {
  const m = new RegExp(`^${prefix}([0-9a-f]{32})_[A-Za-z0-9_-]{43}$`).exec(token);
  return m ? uuidFromHex(m[1]!) : null;
}

/**
 * Decided 2026-12-08 (owner): one sign-in for several businesses (a linked connection). Its tokens
 * name the linked connection, not a business, as it spans several; each request still picks one
 * business (the X-Organization-Id header) and runs as that business's own connection.
 *
 * - `mol_<linked connection>_<expiry>_<signature>`: an access token, good for an hour, signed.
 * - `mos_<secret>`: its refresh token, stored as a hash and replaced on every use.
 */
export const LINKED_ACCESS_PREFIX = 'mol_';
export const LINKED_REFRESH_PREFIX = 'mos_';

export function issueLinkedAccessToken(
  connectionId: string,
  now = Date.now(),
): { token: string; expiresIn: number } {
  const exp = Math.floor(now / 1000) + ACCESS_TTL_SECONDS;
  const payload = `L${hex(connectionId)}_${exp.toString(36)}`;
  return {
    token: `${LINKED_ACCESS_PREFIX}${payload.slice(1)}_${sign(payload)}`,
    expiresIn: ACCESS_TTL_SECONDS,
  };
}

const LINKED = /^mol_([0-9a-f]{32})_([0-9a-z]{1,12})_([A-Za-z0-9_-]{43})$/;

export type LinkedCheck =
  { ok: true; connectionId: string } | { ok: false; reason: 'malformed' | 'expired' };

export function verifyLinkedAccessToken(token: string, now = Date.now()): LinkedCheck {
  const m = LINKED.exec(token);
  if (!m) return { ok: false, reason: 'malformed' };
  // "L" keeps these signatures apart from single-business ones.
  const payload = `L${m[1]}_${m[2]}`;
  const given = Buffer.from(m[3]!);
  const expected = Buffer.from(sign(payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: 'malformed' };
  }
  if (parseInt(m[2]!, 36) * 1000 <= now) return { ok: false, reason: 'expired' };
  return { ok: true, connectionId: uuidFromHex(m[1]!) };
}

export const issueLinkedRefresh = () =>
  `${LINKED_REFRESH_PREFIX}${randomBytes(32).toString('base64url')}`;
export const isLinkedRefresh = (token: string) => /^mos_[A-Za-z0-9_-]{43}$/.test(token);
