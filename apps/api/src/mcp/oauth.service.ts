import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  CODE_PREFIX,
  CODE_TTL_MS,
  issueAccessToken,
  issueLinkedAccessToken,
  issueLinkedRefresh,
  issueSecret,
  isLinkedRefresh,
  LINKED_ACCESS_PREFIX,
  REFRESH_PREFIX,
  REFRESH_TTL_MS,
  secretOrganization,
  sha256,
  verifyAccessToken,
  verifyLinkedAccessToken,
} from '../agents/connection-tokens';
import { type LinkedMember } from '../agents/agent-keys.service';
import { AGENT_SCOPES } from '../agents/scopes';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';

/** An error answered in the OAuth form ({ error, error_description }), RFC 6749 section 5.2. */
export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

/** A redirect URI: https, or http on this computer for desktop apps (OAuth 2.1, RFC 8252). */
const redirectUri = z
  .string()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
      if (u.hash) return false;
      if (u.protocol === 'https:') return true;
      return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    } catch {
      return false;
    }
  }, 'Each redirect URI must be https, or http://localhost for an app on this computer.');

const registerSchema = z.object({
  client_name: z.string().trim().min(1).max(100).optional(),
  redirect_uris: z.array(redirectUri).min(1).max(10),
  token_endpoint_auth_method: z
    .enum(['none', 'client_secret_post', 'client_secret_basic'])
    .optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  client_uri: z.string().url().max(2000).optional(),
  scope: z.string().max(200).optional(),
});

/** What the consent screen sends when the owner approves. */
export const approveSchema = z.strictObject({
  clientId: z.string().uuid(),
  redirectUri: z.string().max(2000),
  codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/, 'Not a PKCE code challenge.'),
  codeChallengeMethod: z.literal('S256'),
  state: z.string().max(1000).optional(),
  resource: z.string().max(2000).optional(),
  access: z.enum(['read', 'write']),
  scopes: z
    .array(z.enum(AGENT_SCOPES))
    .max(AGENT_SCOPES.length)
    .refine((s) => new Set(s).size === s.length, 'List each area once.')
    .default([]),
  /**
   * Decided 2026-12-08 (owner): every business to connect, when more than one. The business in
   * the X-Organization-Id header must be one of them; the caller must own each.
   */
  organizationIds: z
    .array(z.string().uuid())
    .min(1)
    .max(20)
    .refine((s) => new Set(s).size === s.length, 'List each business once.')
    .optional(),
});
export type ApproveInput = z.infer<typeof approveSchema>;

const scopeText = (access: string) => (access === 'write' ? 'read write' : 'read');
const s256 = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Decided 2026-12-08 (owner): "Sign in with HAYDAR" for the MCP connector, OAuth 2.1 with PKCE and
 * dynamic client registration (RFC 7591), so ChatGPT and Claude connect with one URL. On the
 * consent screen the owner picks the organization, Read or Read and write, and the areas; the
 * connection made from it is an agent key of kind 'oauth', bound by every key rule. Only the
 * organization's owner can connect it, as only the owner makes API keys.
 */
@Injectable()
export class OAuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Dynamic client registration: ChatGPT or Claude registers itself before the first sign-in. */
  async register(body: unknown) {
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0];
      throw new OAuthError(
        field === 'redirect_uris' ? 'invalid_redirect_uri' : 'invalid_client_metadata',
        issue?.message ?? 'The registration is not valid.',
      );
    }
    const input = parsed.data;
    if (input.grant_types?.some((g) => !['authorization_code', 'refresh_token'].includes(g))) {
      throw new OAuthError(
        'invalid_client_metadata',
        'Only authorization_code and refresh_token are supported.',
      );
    }
    if (input.response_types?.some((r) => r !== 'code')) {
      throw new OAuthError('invalid_client_metadata', 'Only the code response type is supported.');
    }
    const method = input.token_endpoint_auth_method ?? 'none';
    const secret = method === 'none' ? null : randomBytes(32).toString('base64url');
    const row = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.oAuthClient.create({
        data: {
          name: input.client_name ?? 'AI app',
          redirectUris: input.redirect_uris,
          tokenEndpointAuthMethod: method,
          clientSecretHash: secret ? sha256(secret) : null,
          clientUri: input.client_uri ?? null,
        },
      }),
    );
    return {
      client_id: row.id,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
      client_name: row.name,
      redirect_uris: row.redirectUris,
      token_endpoint_auth_method: method,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      ...(row.clientUri ? { client_uri: row.clientUri } : {}),
    };
  }

  /** For the consent screen: the app's name, and whether the redirect URI is one it registered. */
  async client(clientId: string, redirect: string | undefined) {
    const row = await this.findClient(clientId);
    if (!row) throw Errors.notFound('App');
    return {
      id: row.id,
      name: row.name,
      clientUri: row.clientUri,
      redirectUriOk: Boolean(redirect && row.redirectUris.includes(redirect)),
    };
  }

  private findClient(id: string) {
    if (!z.string().uuid().safeParse(id).success) return Promise.resolve(null);
    return this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.oAuthClient.findUnique({ where: { id } }),
    );
  }

  /**
   * The owner approved on the consent screen: a one-time code for the app, good for 5 minutes.
   * Returns where to send the browser.
   */
  async approve(user: AuthUser, org: OrgContext, input: ApproveInput) {
    if (!org.owner || user.viaBot) {
      throw Errors.forbidden('Only the owner can connect an AI app to this organization.');
    }
    const client = await this.findClient(input.clientId);
    if (!client) throw Errors.notFound('App');
    if (!client.redirectUris.includes(input.redirectUri)) {
      throw Errors.badRequest('REDIRECT_URI', 'This app did not register that redirect address.');
    }
    // Decided 2026-12-08 (owner): one sign-in may cover several businesses the caller owns.
    const ids = input.organizationIds ?? [org.organizationId];
    if (!ids.includes(org.organizationId)) {
      throw Errors.badRequest(
        'ORGANIZATION_NOT_CHOSEN',
        'The business in the X-Organization-Id header must be one of organizationIds.',
      );
    }
    const others = ids.filter((id) => id !== org.organizationId);
    if (others.length) {
      const owned = await this.db.run({ organizationId: null, userId: user.userId }, (tx) =>
        tx.membership.count({
          where: {
            userId: user.userId,
            organizationId: { in: others },
            status: 'active',
            role: 'admin',
            owner: true,
          },
        }),
      );
      if (owned !== others.length) {
        throw Errors.forbidden('You can connect only businesses you own.');
      }
    }
    const linked = others.length ? [org.organizationId, ...others] : [];
    const code = issueSecret(CODE_PREFIX, org.organizationId);
    await this.db.run(dbContext(user, org), async (tx) => {
      const row = await tx.oAuthCode.create({
        data: {
          organizationId: org.organizationId,
          clientId: client.id,
          userId: user.userId,
          codeHash: sha256(code),
          redirectUri: input.redirectUri,
          codeChallenge: input.codeChallenge,
          access: input.access,
          scopes: input.scopes,
          resource: input.resource ?? null,
          organizationIds: linked,
          expiresAt: new Date(Date.now() + CODE_TTL_MS),
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'oauth.consent',
        entity: 'oauth_code',
        entityId: row.id,
        after: {
          app: client.name,
          access: input.access,
          scopes: input.scopes,
          ...(linked.length ? { businesses: linked.length } : {}),
        },
      });
    });
    // Each other business's own log shows the consent too.
    for (const id of others) {
      await this.db.run({ organizationId: id, userId: user.userId }, (tx) =>
        this.audit.record(tx, {
          organizationId: id,
          actor: actorFor(user),
          action: 'oauth.consent',
          entity: 'organization',
          entityId: id,
          after: {
            app: client.name,
            access: input.access,
            scopes: input.scopes,
            businesses: linked.length,
          },
        }),
      );
    }
    const to = new URL(input.redirectUri);
    to.searchParams.set('code', code);
    if (input.state !== undefined) to.searchParams.set('state', input.state);
    return { redirectTo: to.toString() };
  }

  /** Checks the app's own secret when it registered as a confidential client. */
  private async authenticateClient(form: Record<string, string>, basic: string | null) {
    let clientId = form.client_id;
    let secret = form.client_secret;
    if (basic) {
      const decoded = Buffer.from(basic, 'base64').toString('utf8');
      const i = decoded.indexOf(':');
      if (i > 0) {
        clientId = decodeURIComponent(decoded.slice(0, i));
        secret = decodeURIComponent(decoded.slice(i + 1));
      }
    }
    if (!clientId) throw new OAuthError('invalid_client', 'client_id is missing.', 401);
    const client = await this.findClient(clientId);
    if (!client) throw new OAuthError('invalid_client', 'Unknown client.', 401);
    if (client.tokenEndpointAuthMethod !== 'none') {
      if (!secret || !client.clientSecretHash || !same(sha256(secret), client.clientSecretHash)) {
        throw new OAuthError('invalid_client', 'The client secret is wrong.', 401);
      }
    }
    return client;
  }

  /** The token endpoint: a code (with its PKCE verifier) or a refresh token for new tokens. */
  async token(form: Record<string, string>, basic: string | null) {
    const client = await this.authenticateClient(form, basic);
    if (form.grant_type === 'authorization_code') return this.exchangeCode(client, form);
    if (form.grant_type === 'refresh_token') return this.refresh(client, form);
    throw new OAuthError(
      'unsupported_grant_type',
      'Use authorization_code or refresh_token as grant_type.',
    );
  }

  private async exchangeCode(client: { id: string; name: string }, form: Record<string, string>) {
    const code = form.code ?? '';
    const organizationId = secretOrganization(CODE_PREFIX, code);
    if (!organizationId) throw new OAuthError('invalid_grant', 'The code is not valid.');
    if (!form.code_verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(form.code_verifier)) {
      throw new OAuthError('invalid_grant', 'A valid code_verifier (PKCE) is required.');
    }
    const refresh = issueSecret(REFRESH_PREFIX, organizationId);
    const created = await this.db.run({ organizationId, userId: null }, async (tx) => {
      const row = await tx.oAuthCode.findUnique({ where: { codeHash: sha256(code) } });
      if (
        !row ||
        row.organizationId !== organizationId ||
        row.clientId !== client.id ||
        row.usedAt ||
        row.expiresAt.getTime() <= Date.now()
      ) {
        return null;
      }
      if (form.redirect_uri !== row.redirectUri) return 'redirect' as const;
      if (!same(s256(form.code_verifier!), row.codeChallenge)) return 'pkce' as const;
      // One use only, even when two requests race.
      const used = await tx.oAuthCode.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date(), version: { increment: 1 } },
      });
      if (used.count !== 1) return null;
      // Several businesses: made below, one business at a time.
      if (row.organizationIds.length > 1) return { linked: row };
      const key = await tx.agentKey.create({
        data: {
          organizationId,
          name: client.name.slice(0, 60),
          kind: 'oauth',
          clientId: client.id,
          access: row.access,
          scopes: row.scopes,
          // Not used to sign in (the access token names the connection); unique by design.
          tokenHash: sha256(randomBytes(32).toString('hex')),
          hint: refresh.slice(-4),
          createdById: row.userId,
          refreshHash: sha256(refresh),
          refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        },
      });
      await this.audit.record(tx, {
        organizationId,
        actor: { type: 'user', id: row.userId },
        action: 'agent_key.create',
        entity: 'agent_key',
        entityId: key.id,
        after: { name: key.name, kind: 'oauth', access: key.access, scopes: key.scopes },
      });
      return key;
    });
    if (created === 'redirect') {
      throw new OAuthError('invalid_grant', 'redirect_uri does not match the authorization.');
    }
    if (created === 'pkce') throw new OAuthError('invalid_grant', 'The code_verifier is wrong.');
    if (!created) {
      throw new OAuthError('invalid_grant', 'The code is not valid, was used or has expired.');
    }
    if ('linked' in created) return this.createLinked(client, created.linked);
    const access = issueAccessToken(organizationId, created.id);
    return {
      access_token: access.token,
      token_type: 'Bearer',
      expires_in: access.expiresIn,
      refresh_token: refresh,
      scope: scopeText(created.access),
    };
  }

  /**
   * Decided 2026-12-08 (owner): a sign-in for several businesses. Each business gets its own
   * connection (written under that business's row-level security and audited there), and one
   * linked connection holds them, with the refresh token.
   */
  private async createLinked(
    client: { id: string; name: string },
    code: { userId: string; access: string; scopes: string[]; organizationIds: string[] },
  ) {
    const members: LinkedMember[] = [];
    for (const organizationId of code.organizationIds) {
      const key = await this.db.run({ organizationId, userId: null }, async (tx) => {
        const row = await tx.agentKey.create({
          data: {
            organizationId,
            name: client.name.slice(0, 60),
            kind: 'oauth',
            clientId: client.id,
            access: code.access,
            scopes: code.scopes,
            // Not used to sign in: the linked connection's token names this row.
            tokenHash: sha256(randomBytes(32).toString('hex')),
            hint: 'link',
            createdById: code.userId,
          },
        });
        await this.audit.record(tx, {
          organizationId,
          actor: { type: 'user', id: code.userId },
          action: 'agent_key.create',
          entity: 'agent_key',
          entityId: row.id,
          after: {
            name: row.name,
            kind: 'oauth',
            access: row.access,
            scopes: row.scopes,
            businesses: code.organizationIds.length,
          },
        });
        return row;
      });
      members.push({ organizationId, keyId: key.id });
    }
    const refresh = issueLinkedRefresh();
    const linked = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.agentConnection.create({
        data: {
          userId: code.userId,
          clientId: client.id,
          members: members as unknown as object[],
          access: code.access,
          refreshHash: sha256(refresh),
          refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
        },
      }),
    );
    const access = issueLinkedAccessToken(linked.id);
    return {
      access_token: access.token,
      token_type: 'Bearer',
      expires_in: access.expiresIn,
      refresh_token: refresh,
      scope: scopeText(code.access),
    };
  }

  /** A linked connection's refresh token, replaced on every use. */
  private async refreshLinked(client: { id: string }, token: string) {
    const next = issueLinkedRefresh();
    const row = await this.db.run({ organizationId: null, userId: null }, async (tx) => {
      const found = await tx.agentConnection.findUnique({ where: { refreshHash: sha256(token) } });
      if (
        !found ||
        found.clientId !== client.id ||
        found.revokedAt ||
        !found.refreshExpiresAt ||
        found.refreshExpiresAt.getTime() <= Date.now()
      ) {
        return null;
      }
      const moved = await tx.agentConnection.updateMany({
        where: { id: found.id, refreshHash: sha256(token), revokedAt: null },
        data: {
          refreshHash: sha256(next),
          refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
          version: { increment: 1 },
        },
      });
      return moved.count === 1 ? found : null;
    });
    if (!row) {
      throw new OAuthError(
        'invalid_grant',
        'The refresh token is not valid, was used or the connection was removed.',
      );
    }
    const access = issueLinkedAccessToken(row.id);
    return {
      access_token: access.token,
      token_type: 'Bearer',
      expires_in: access.expiresIn,
      refresh_token: next,
      scope: scopeText(row.access),
    };
  }

  /** The app disconnects a linked connection: it and every business's connection end. */
  private async revokeLinked(client: { id: string }, token: string) {
    let where: { id: string } | { refreshHash: string } | null = null;
    if (token.startsWith(LINKED_ACCESS_PREFIX)) {
      const check = verifyLinkedAccessToken(token);
      if (check.ok) where = { id: check.connectionId };
    } else if (isLinkedRefresh(token)) where = { refreshHash: sha256(token) };
    if (!where) return;
    const w = where;
    const row = await this.db.run({ organizationId: null, userId: null }, async (tx) => {
      const found = await tx.agentConnection.findFirst({
        where: { ...w, clientId: client.id, revokedAt: null },
      });
      if (!found) return null;
      await tx.agentConnection.update({
        where: { id: found.id },
        data: { revokedAt: new Date(), refreshHash: null, version: { increment: 1 } },
      });
      return found;
    });
    if (!row) return;
    for (const m of row.members as unknown as LinkedMember[]) {
      await this.db.run({ organizationId: m.organizationId, userId: null }, async (tx) => {
        const key = await tx.agentKey.findFirst({ where: { id: m.keyId, revokedAt: null } });
        if (!key) return;
        await tx.agentKey.update({
          where: { id: key.id },
          data: { revokedAt: new Date(), version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: m.organizationId,
          actor: { type: 'bot', id: key.id, onBehalfOf: key.createdById },
          action: 'agent_key.delete',
          entity: 'agent_key',
          entityId: key.id,
          before: { name: key.name, access: key.access, kind: key.kind },
        });
      });
    }
  }

  /** A refresh token is replaced on every use; an old one no longer works. */
  private async refresh(client: { id: string }, form: Record<string, string>) {
    const token = form.refresh_token ?? '';
    if (isLinkedRefresh(token)) return this.refreshLinked(client, token);
    const organizationId = secretOrganization(REFRESH_PREFIX, token);
    if (!organizationId) throw new OAuthError('invalid_grant', 'The refresh token is not valid.');
    const next = issueSecret(REFRESH_PREFIX, organizationId);
    const key = await this.db.run({ organizationId, userId: null }, async (tx) => {
      const row = await tx.agentKey.findUnique({ where: { refreshHash: sha256(token) } });
      if (
        !row ||
        row.organizationId !== organizationId ||
        row.kind !== 'oauth' ||
        row.clientId !== client.id ||
        row.revokedAt ||
        !row.refreshExpiresAt ||
        row.refreshExpiresAt.getTime() <= Date.now()
      ) {
        return null;
      }
      const moved = await tx.agentKey.updateMany({
        where: { id: row.id, refreshHash: sha256(token), revokedAt: null },
        data: {
          refreshHash: sha256(next),
          refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
          hint: next.slice(-4),
        },
      });
      return moved.count === 1 ? row : null;
    });
    if (!key) {
      throw new OAuthError(
        'invalid_grant',
        'The refresh token is not valid, was used or the connection was removed.',
      );
    }
    const access = issueAccessToken(organizationId, key.id);
    return {
      access_token: access.token,
      token_type: 'Bearer',
      expires_in: access.expiresIn,
      refresh_token: next,
      scope: scopeText(key.access),
    };
  }

  /**
   * RFC 7009: the app disconnects. Either token removes the whole connection, as Revoke on the AI
   * keys page does. Unknown tokens are not an error.
   */
  async revoke(form: Record<string, string>, basic: string | null) {
    const client = await this.authenticateClient(form, basic);
    const token = form.token ?? '';
    if (token.startsWith(LINKED_ACCESS_PREFIX) || isLinkedRefresh(token)) {
      return this.revokeLinked(client, token);
    }
    let organizationId: string | null;
    let where: { id: string } | { refreshHash: string } | null = null;
    const access = verifyAccessToken(token);
    if (access.ok) {
      organizationId = access.organizationId;
      where = { id: access.connectionId };
    } else {
      organizationId = secretOrganization(REFRESH_PREFIX, token);
      if (organizationId) where = { refreshHash: sha256(token) };
    }
    if (!organizationId || !where) return;
    const orgId = organizationId;
    await this.db.run({ organizationId: orgId, userId: null }, async (tx) => {
      const row = await tx.agentKey.findFirst({
        where: { ...where, kind: 'oauth', clientId: client.id, revokedAt: null },
      });
      if (!row) return;
      await tx.agentKey.update({
        where: { id: row.id },
        data: { revokedAt: new Date(), refreshHash: null, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: orgId,
        actor: { type: 'bot', id: row.id, onBehalfOf: row.createdById },
        action: 'agent_key.delete',
        entity: 'agent_key',
        entityId: row.id,
        before: { name: row.name, access: row.access, kind: row.kind },
      });
    });
  }
}
