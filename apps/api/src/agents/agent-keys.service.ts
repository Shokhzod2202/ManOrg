import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { actorFor, AuditService } from '../audit/audit.service';
import { AppError, Errors } from '../common/errors';
import {
  type AgentKeyRef,
  type AuthUser,
  dbContext,
  type OrgContext,
} from '../common/request-context';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import {
  ACCESS_PREFIX,
  LINKED_ACCESS_PREFIX,
  verifyAccessToken,
  verifyLinkedAccessToken,
} from './connection-tokens';

export type AgentAccess = 'read' | 'write';

/** Keys look like `mok_<organization id without dashes>_<secret>`. */
const PREFIX = 'mok_';
const KEY = /^mok_([0-9a-f]{32})_([A-Za-z0-9_-]{40,64})$/;
const hash = (key: string) => createHash('sha256').update(key).digest('hex');
/** "Last used" is written at most this often, not on every request. */
const USED_EVERY_MS = 60_000;
const READ_METHODS = new Set(['GET', 'HEAD']);

/** An owner-made key, or the access token of a ChatGPT or Claude connection (MCP connector). */
export const isAgentKey = (token: string) =>
  token.startsWith(PREFIX) ||
  token.startsWith(ACCESS_PREFIX) ||
  token.startsWith(LINKED_ACCESS_PREFIX);

/** One business in a linked connection: its own connection (agent key) there. */
export interface LinkedMember {
  organizationId: string;
  keyId: string;
}

/** A key or connection the token stands for, and who it acts for. */
export interface ResolvedAgent {
  user: AuthUser & { agentKey: AgentKeyRef };
  kind: 'key' | 'oauth';
  /** Set when the token is a linked connection's (several businesses). */
  linkedId?: string;
}

/**
 * Decided 2026-11-29: API keys the owner gives outside bots (Grok and other agents) so they can
 * use the app's API directly. A key belongs to one organization and acts there as the bot for
 * the owner who made it: the bot's column of the permission matrix and the Bot permissions
 * switches apply, owner-only data stays hidden, and every change is audited as the bot with the
 * key as actor and the owner on whose behalf it acted. "read" keys may only read; "write" keys may
 * also add and change; no key deletes anything (CLAUDE.md rule 7). Only a hash is stored, so the
 * key is shown once; deleting it stops it at once and leaves other keys working.
 */
@Injectable()
export class AgentKeysService {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private ownerOnly(user: AuthUser, org: OrgContext) {
    if (!org.owner || user.viaBot) {
      throw Errors.forbidden('Only the owner can manage API keys for bots.');
    }
  }

  list(user: AuthUser, org: OrgContext) {
    this.ownerOnly(user, org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.agentKey.findMany({
        where: { organizationId: org.organizationId, revokedAt: null },
        orderBy: { createdAt: 'asc' },
        include: { client: { select: { name: true } } },
      });
      return { items: rows.map(present) };
    });
  }

  create(
    user: AuthUser,
    org: OrgContext,
    input: { name: string; access: AgentAccess; scopes?: string[]; expiresInDays?: number },
  ) {
    this.ownerOnly(user, org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const key = `${PREFIX}${org.organizationId.replace(/-/g, '')}_${randomBytes(32).toString('base64url')}`;
      const row = await tx.agentKey.create({
        data: {
          organizationId: org.organizationId,
          name: input.name,
          access: input.access,
          scopes: input.scopes ?? [],
          expiresAt: input.expiresInDays
            ? new Date(Date.now() + input.expiresInDays * 86_400_000)
            : null,
          tokenHash: hash(key),
          hint: key.slice(-4),
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'agent_key.create',
        entity: 'agent_key',
        entityId: row.id,
        after: {
          name: row.name,
          access: row.access,
          scopes: row.scopes,
          expiresAt: row.expiresAt,
        },
      });
      // The only time the key leaves the server.
      return { ...present(row), key };
    });
  }

  revoke(user: AuthUser, org: OrgContext, id: string) {
    this.ownerOnly(user, org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.agentKey.findFirst({
        where: { id, organizationId: org.organizationId, revokedAt: null },
      });
      if (!before) throw Errors.notFound('Key');
      await tx.agentKey.update({
        where: { id },
        data: { revokedAt: new Date(), revokedById: user.userId, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'agent_key.delete',
        entity: 'agent_key',
        entityId: id,
        before: { name: before.name, access: before.access, kind: before.kind },
      });
    });
  }

  /**
   * Turns a key, or a connection's access token, into the user it acts for. Unknown, deleted,
   * expired or malformed tokens, and those whose maker is no longer the organization's owner, are
   * refused as unauthenticated. No route rules here; see authenticate.
   */
  async resolve(token: string, requestedOrg?: string | null): Promise<ResolvedAgent> {
    if (token.startsWith(LINKED_ACCESS_PREFIX)) {
      // Decided 2026-12-08 (owner): one sign-in for several businesses. The request names the
      // business; it then runs as that business's own connection, with every rule below.
      const linked = await this.linked(token);
      const only = linked.members.length === 1 ? linked.members[0]!.organizationId : null;
      const org = requestedOrg || only;
      if (!org) {
        throw Errors.badRequest(
          'ORGANIZATION_REQUIRED',
          'This connection works in several businesses: send the X-Organization-Id header.',
        );
      }
      const member = linked.members.find((m) => m.organizationId === org);
      if (!member) throw Errors.forbidden('This connection does not include that business.');
      const agent = await this.resolveKey(member.organizationId, {
        id: member.keyId,
        kind: 'oauth',
      });
      return { ...agent, linkedId: linked.id };
    }
    let organizationId: string;
    let where: { tokenHash: string } | { id: string; kind: 'oauth' };
    if (token.startsWith(ACCESS_PREFIX)) {
      // Decided 2026-12-08 (MCP connector): a ChatGPT or Claude connection's access token.
      const check = verifyAccessToken(token);
      if (!check.ok) {
        throw Errors.unauthenticated(
          check.reason === 'expired'
            ? 'This access token has expired. Refresh it.'
            : 'This access token is not valid.',
        );
      }
      organizationId = check.organizationId;
      where = { id: check.connectionId, kind: 'oauth' };
    } else {
      const m = KEY.exec(token);
      if (!m) throw Errors.unauthenticated('This API key is not valid.');
      const hex = m[1]!;
      organizationId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      where = { tokenHash: hash(token) };
    }
    return this.resolveKey(organizationId, where);
  }

  /** Every business of a linked connection that still works (removed ones are left out). */
  async resolveLinked(token: string): Promise<ResolvedAgent[]> {
    const linked = await this.linked(token);
    const out: ResolvedAgent[] = [];
    for (const m of linked.members) {
      try {
        const agent = await this.resolveKey(m.organizationId, { id: m.keyId, kind: 'oauth' });
        out.push({ ...agent, linkedId: linked.id });
      } catch (e) {
        // Removed in that business, or its owner changed: the other businesses keep working.
        if (!(e instanceof AppError) || e.getStatus() !== HttpStatus.UNAUTHORIZED) throw e;
      }
    }
    if (!out.length) throw Errors.unauthenticated('This connection was removed. Connect again.');
    return out;
  }

  /** The linked connection a `mol_` token names; 401 when it is not valid or was removed. */
  private async linked(token: string): Promise<{ id: string; members: LinkedMember[] }> {
    const check = verifyLinkedAccessToken(token);
    if (!check.ok) {
      throw Errors.unauthenticated(
        check.reason === 'expired'
          ? 'This access token has expired. Refresh it.'
          : 'This access token is not valid.',
      );
    }
    // Account-level (no business data), like refresh tokens.
    const row = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.agentConnection.findFirst({ where: { id: check.connectionId, revokedAt: null } }),
    );
    if (!row) throw Errors.unauthenticated('This connection was removed. Connect again.');
    return { id: row.id, members: row.members as unknown as LinkedMember[] };
  }

  /** One business's key or connection, with every rule: not removed, not expired, owner still. */
  private async resolveKey(
    organizationId: string,
    where: { tokenHash: string } | { id: string; kind: 'oauth' },
  ): Promise<ResolvedAgent> {
    const key = await this.db.run({ organizationId, userId: null }, (tx) =>
      tx.agentKey.findFirst({ where: { ...where, revokedAt: null } }),
    );
    if (!key || key.organizationId !== organizationId) {
      throw Errors.unauthenticated(
        'tokenHash' in where
          ? 'This API key is not valid or was deleted.'
          : 'This connection was removed. Connect again.',
      );
    }
    // Store platform M5: a key with an end date stops then.
    if (key.expiresAt && key.expiresAt.getTime() <= Date.now()) {
      throw Errors.unauthenticated('This API key has expired. The owner can make a new one.');
    }
    const owner = await this.db.run({ organizationId: null, userId: key.createdById }, (tx) =>
      tx.membership.findFirst({
        where: {
          userId: key.createdById,
          organizationId,
          status: 'active',
          role: 'admin',
          owner: true,
        },
        select: { id: true },
      }),
    );
    if (!owner) {
      throw Errors.unauthenticated('The owner who made this key no longer owns the organization.');
    }
    if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > USED_EVERY_MS) {
      await this.db.run({ organizationId, userId: null }, (tx) =>
        tx.agentKey.updateMany({ where: { id: key.id }, data: { lastUsedAt: new Date() } }),
      );
    }
    const agentKey: AgentKeyRef = {
      id: key.id,
      name: key.name,
      access: key.access as AgentAccess,
      organizationId,
      scopes: key.scopes,
    };
    return {
      user: { userId: key.createdById, viaBot: true, agentKey },
      kind: key.kind === 'oauth' ? 'oauth' : 'key',
    };
  }

  /** Resolves the token, then applies the rules for the route before it runs. */
  async authenticate(
    token: string,
    method: string,
    orgRoute: boolean,
    requestedOrg?: string | null,
  ): Promise<AuthUser> {
    const { user } = await this.resolve(token, requestedOrg);
    // Rules before the route runs, so nothing is half done.
    if (!orgRoute) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'AGENT_ROUTE_NOT_ALLOWED',
        'API keys work only on the organization endpoints, not on sign-in or account settings.',
      );
    }
    if (method === 'DELETE') {
      throw new AppError(HttpStatus.FORBIDDEN, 'AGENT_NO_DELETE', 'Bots cannot delete anything.');
    }
    if (user.agentKey.access !== 'write' && !READ_METHODS.has(method)) {
      throw new AppError(
        HttpStatus.FORBIDDEN,
        'AGENT_READ_ONLY',
        'This API key may only read. The owner can make a key that may also add and change.',
      );
    }
    this.limit(user.agentKey.id);
    return user;
  }

  /** Counts a request against the key's limit (the MCP endpoint's own requests). */
  count(id: string) {
    this.limit(id);
  }

  /** A simple per-key limit, so a runaway bot cannot flood the server. */
  private limit(id: string) {
    const now = Date.now();
    const w = this.windows.get(id);
    if (!w || now - w.start >= 60_000) {
      this.windows.set(id, { start: now, count: 1 });
      return;
    }
    w.count += 1;
    if (w.count > env().AGENT_REQUESTS_PER_MINUTE) {
      throw new AppError(
        HttpStatus.TOO_MANY_REQUESTS,
        'AGENT_RATE_LIMITED',
        `Too many requests: at most ${env().AGENT_REQUESTS_PER_MINUTE} a minute per key.`,
      );
    }
  }
}

function present(row: {
  id: string;
  name: string;
  access: string;
  hint: string;
  scopes: string[];
  expiresAt: Date | null;
  createdAt: Date;
  lastUsedAt: Date | null;
  kind?: string;
  client?: { name: string } | null;
}) {
  return {
    id: row.id,
    name: row.name,
    // Decided 2026-12-08 (MCP connector): a key the owner made, or a ChatGPT/Claude connection.
    kind: row.kind === 'oauth' ? ('oauth' as const) : ('key' as const),
    app: row.client?.name ?? null,
    access: row.access as AgentAccess,
    hint: row.hint,
    scopes: row.scopes,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}
