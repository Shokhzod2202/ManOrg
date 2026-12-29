import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/** Moves a person's used refresh tokens past the 10-second grace (decided 2026-11-29). */
const pastGrace = (userId: string) =>
  asOwner({ organizationId: null, userId }, (tx) =>
    tx.refreshToken.updateMany({
      where: { userId, revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    }),
  );

let app: INestApplication;
let api: Api;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('POST /auth/register (ACC-2)', () => {
  it('creates an account with no organization and signs it in', async () => {
    const res = await api.http
      .post('/api/v1/auth/register')
      .send({ name: ' Mina Park ', email: 'Mina@Example.com', password: 'Password123!' })
      .expect(201);
    expect(res.body.user).toEqual({
      id: expect.any(String),
      name: 'Mina Park',
      email: 'mina@example.com',
    });
    expect(res.body.tokens).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    const me = await api.http
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${res.body.tokens.accessToken}`)
      .expect(200);
    expect(me.body.memberships).toEqual([]);
    const audit = await auditFor(res.body.user.id, {
      organizationId: null,
      userId: res.body.user.id,
    });
    expect(audit.map((a) => a.action)).toEqual(['user.register']);
    expect(JSON.stringify(audit)).not.toMatch(/password/i);
  });

  it('takes a password of 8 characters and refuses 7 (owner, 2026-12-28)', async () => {
    const send = (password: string) =>
      api.http
        .post('/api/v1/auth/register')
        .send({ name: 'Eight', email: 'eight@example.com', password });
    const short = await send('1234567').expect(400);
    expect(short.body.error.fields.password).toEqual(['Use at least 8 characters.']);
    await send('12345678').expect(201);
  });

  it('rejects a duplicate sign-in identifier, whatever its case', async () => {
    const res = await api.http
      .post('/api/v1/auth/register')
      .send({ name: 'Other', email: 'MINA@example.com', password: 'Password123!' })
      .expect(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('validates the body and names each bad field', async () => {
    const res = await api.http
      .post('/api/v1/auth/register')
      .send({ name: '', email: 'nope', password: 'short', role: 'admin' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(res.body.error.fields).sort()).toEqual([
      'email',
      'name',
      'password',
      'role',
    ]);
  });
});

describe('POST /auth/login', () => {
  it('signs in with the right password', async () => {
    const res = await api.http
      .post('/api/v1/auth/login')
      .send({ email: 'mina@example.com', password: 'Password123!' })
      .expect(200);
    expect(res.body.user.email).toBe('mina@example.com');
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await api.http
      .post('/api/v1/auth/login')
      .send({ email: 'mina@example.com', password: 'Wrong-password' })
      .expect(401);
    const unknown = await api.http
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password: 'Wrong-password' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });
});

describe('POST /auth/logout', () => {
  it('ends the session: later tokens from the same sign-in stop working', async () => {
    const session = await api.register('Leaver');
    const next = await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    await api.http
      .post('/api/v1/auth/logout')
      .send({ refreshToken: next.body.tokens.refreshToken })
      .expect(204);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: next.body.tokens.refreshToken })
      .expect(401);
    // Unknown tokens get the same answer.
    await api.http.post('/api/v1/auth/logout').send({ refreshToken: 'not-a-token' }).expect(204);
  });
});

describe('POST /auth/refresh', () => {
  it('rotates the refresh token and refuses the old one', async () => {
    const session = await api.register('Rotator');
    const first = await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    expect(first.body.tokens.refreshToken).not.toBe(session.refreshToken);
    await pastGrace(session.userId);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(401);
  });

  it('revokes the whole family when a used token is presented again', async () => {
    const session = await api.register('Victim');
    const next = await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    // An attacker replays the stolen first token after the grace...
    await pastGrace(session.userId);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(401);
    // ...so the legitimate newer token stops working too.
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: next.body.tokens.refreshToken })
      .expect(401);
  });

  it('keeps the session when an answer was lost: the same token again within seconds', async () => {
    // Decided 2026-11-29 (product owner): the page was reloaded while refreshing, so the browser
    // never got the new token and sends the old one again.
    const session = await api.register('Reloader');
    const first = await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    const again = await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    // Both new tokens are live in the same session.
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: again.body.tokens.refreshToken })
      .expect(200);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first.body.tokens.refreshToken })
      .expect(200);
  });

  it('gives no grace after sign-out', async () => {
    const session = await api.register('Leaver');
    const next = await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(200);
    await api.http
      .post('/api/v1/auth/logout')
      .send({ refreshToken: next.body.tokens.refreshToken })
      .expect(204);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(401);
  });

  it('refuses an unknown token', async () => {
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: 'not-a-real-refresh-token' })
      .expect(401);
  });
});

describe('access tokens', () => {
  it('protects every non-public route', async () => {
    const res = await api.http.get('/api/v1/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    await api.http.get('/api/v1/me').set('Authorization', 'Bearer not.a.jwt').expect(401);
  });

  it('does not accept a refresh token as an access token', async () => {
    const session = await api.register('Mixer');
    await api.http
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.refreshToken}`)
      .expect(401);
  });

  it('leaves /health public', async () => {
    await api.http.get('/api/v1/health').expect(200, { status: 'ok' });
  });
});

describe('sign-in rate limit (spec section 12)', () => {
  it('answers 429 after the configured number of attempts per minute', async () => {
    const limited = await createTestApp({ AUTH_RATE_LIMIT_PER_MINUTE: '3' });
    try {
      const http = request(limited.getHttpServer());
      for (let i = 0; i < 3; i += 1) {
        await http
          .post('/api/v1/auth/login')
          .send({ email: 'x@example.com', password: 'nope' })
          .expect(401);
      }
      const res = await http
        .post('/api/v1/auth/login')
        .send({ email: 'x@example.com', password: 'nope' })
        .expect(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
      // Refresh has its own, higher limit: page loads must not sign a bakery out.
      for (let i = 0; i < 6; i += 1) {
        await http
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: 'unknown-refresh-token' })
          .expect(401);
      }
    } finally {
      await limited.close();
    }
  });

  it('counts each client behind the web server separately (trusted forwarding hop)', async () => {
    const limited = await createTestApp({ AUTH_RATE_LIMIT_PER_MINUTE: '2' });
    try {
      const http = request(limited.getHttpServer());
      const attempt = (ip: string) =>
        http
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email: 'x@example.com', password: 'nope' });
      await attempt('203.0.113.1').expect(401);
      await attempt('203.0.113.1').expect(401);
      await attempt('203.0.113.1').expect(429);
      await attempt('203.0.113.2').expect(401);
    } finally {
      await limited.close();
    }
  });
});

/**
 * Decided 2026-12-29 (issue 140): a person who runs a store and a bakery opens one app from the
 * other without signing in again, with a one-time code.
 */
describe('one-time code between the store app and the Bakery app', () => {
  const make = (token: string) =>
    api.http.post('/api/v1/me/session-handoff').set('Authorization', `Bearer ${token}`);
  const redeem = (code: string) => api.http.post('/api/v1/auth/handoff').send({ code });

  it('signs the same person in, with a session of its own, once', async () => {
    const owner = await api.register('Two Shops');
    const { code, expiresAt } = (await make(owner.accessToken).expect(201)).body;
    expect(new Date(expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(60_000);
    const res = await redeem(code).expect(200);
    expect(res.body.user).toEqual({ id: owner.userId, name: owner.name, email: owner.email });
    const me = await api.http
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${res.body.tokens.accessToken}`)
      .expect(200);
    expect(me.body.id).toBe(owner.userId);
    await redeem(code).expect(401);
    // Signing out in one app leaves the other signed in.
    await api.http
      .post('/api/v1/auth/logout')
      .send({ refreshToken: res.body.tokens.refreshToken })
      .expect(204);
    await api.http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: owner.refreshToken })
      .expect(200);
    const audit = await auditFor(owner.userId, { organizationId: null, userId: owner.userId });
    expect(audit.filter((a) => a.action === 'auth.handoff_sign_in')).toHaveLength(1);
    // Neither the code nor its hash is written anywhere a person can read.
    expect(JSON.stringify(audit)).not.toContain(code);
  });

  it('of two requests with one code, one wins', async () => {
    const owner = await api.register('Double Tap');
    const { code } = (await make(owner.accessToken).expect(201)).body;
    const both = await Promise.all([redeem(code), redeem(code)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('refuses an unknown, replaced or old code, and a bad body', async () => {
    const owner = await api.register('Old Code');
    await redeem('x'.repeat(43)).expect(401);
    await redeem('short').expect(400);
    const first = (await make(owner.accessToken).expect(201)).body.code;
    const second = (await make(owner.accessToken).expect(201)).body.code;
    await redeem(first).expect(401);
    await asOwner({ organizationId: null, userId: owner.userId }, (tx) =>
      tx.sessionHandoff.updateMany({
        where: { userId: owner.userId },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    await redeem(second).expect(401);
  });

  it('dies when the person signs out everywhere', async () => {
    const owner = await api.register('Signs Out');
    const { code } = (await make(owner.accessToken).expect(201)).body;
    await api.http
      .post('/api/v1/me/sign-out-everywhere')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(204);
    await redeem(code).expect(401);
  });

  it('is made only by a signed-in person, never by an API key', async () => {
    await api.http.post('/api/v1/me/session-handoff').expect(401);
    const owner = await api.register('Has A Bot');
    const storeId = await api.createOrganization(owner, 'Bot Mart', 'contractor');
    const key = (
      await api.as(owner, storeId).post('/agent-keys').send({ name: 'Bot', access: 'write' })
    ).body.key as string;
    await make(key).expect(403);
  });
});
