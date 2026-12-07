import { describe, expect, it, vi } from 'vitest';
import {
  CODE_PREFIX,
  issueAccessToken,
  issueSecret,
  REFRESH_PREFIX,
  secretOrganization,
  verifyAccessToken,
} from './connection-tokens';

// Hoisted above the imports by vitest.
vi.mock('../config/env', () => ({
  env: () => ({ JWT_ACCESS_SECRET: 'test-access-secret-0123456789' }),
}));

const ORG = '0b9f8a3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';
const CONN = '11111111-2222-4333-8444-555555555555';

describe('MCP connection tokens (decided 2026-12-08)', () => {
  it('an access token names its organization and connection', () => {
    const { token, expiresIn } = issueAccessToken(ORG, CONN, 1_000_000);
    expect(token.startsWith('moa_')).toBe(true);
    expect(expiresIn).toBe(3600);
    expect(verifyAccessToken(token, 1_000_000)).toEqual({
      ok: true,
      organizationId: ORG,
      connectionId: CONN,
    });
  });

  it('expires after an hour', () => {
    const { token } = issueAccessToken(ORG, CONN, 1_000_000);
    expect(verifyAccessToken(token, 1_000_000 + 3_600_000)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('a changed token is refused', () => {
    const { token } = issueAccessToken(ORG, CONN, 1_000_000);
    const other = issueAccessToken('22222222-2222-4333-8444-555555555555', CONN, 1_000_000).token;
    // Another organization's signature on this organization's payload.
    const forged = `${token.slice(0, token.lastIndexOf('_'))}${other.slice(other.lastIndexOf('_'))}`;
    expect(verifyAccessToken(forged, 1_000_000).ok).toBe(false);
    expect(verifyAccessToken('moa_nonsense', 1_000_000).ok).toBe(false);
  });

  it('refresh tokens and codes name their organization', () => {
    const r = issueSecret(REFRESH_PREFIX, ORG);
    expect(secretOrganization(REFRESH_PREFIX, r)).toBe(ORG);
    expect(secretOrganization(CODE_PREFIX, r)).toBeNull();
    expect(secretOrganization(CODE_PREFIX, issueSecret(CODE_PREFIX, ORG))).toBe(ORG);
  });
});
