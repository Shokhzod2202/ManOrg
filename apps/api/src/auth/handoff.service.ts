import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuditService, userActor } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type AuthResult } from './auth.service';
import { TokensService } from './tokens.service';

/** A code works this long, and once: just long enough to open the other app. */
export const HANDOFF_SECONDS = 60;
const AGAIN = 'Sign in again.';
const hash = (code: string) => createHash('sha256').update(code).digest('hex');

/**
 * Decided 2026-12-29 (issue 140): the store app and the Bakery app keep separate sign-ins, so a
 * person who runs a store and a bakery was asked for the password each time they crossed over. The
 * app they are signed in to makes a one-time code; the other app exchanges it for its own session.
 * Only a person's own session can make one, never an API key or the AI bot.
 */
@Injectable()
export class HandoffService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
  ) {}

  create(user: AuthUser): Promise<{ code: string; expiresAt: string }> {
    if (user.agentKey || user.viaBot) throw Errors.forbidden();
    const code = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + HANDOFF_SECONDS * 1000);
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      // A new code replaces an earlier one that was not used.
      await tx.sessionHandoff.updateMany({
        where: { userId: user.userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.sessionHandoff.create({
        data: { userId: user.userId, codeHash: hash(code), expiresAt },
      });
      return { code, expiresAt: expiresAt.toISOString() };
    });
  }

  async redeem(code: string): Promise<AuthResult> {
    const row = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.sessionHandoff.findUnique({ where: { codeHash: hash(code) } }),
    );
    if (!row || row.expiresAt.getTime() <= Date.now()) throw Errors.unauthenticated(AGAIN);
    // The rest runs as that person: their own audit row and session.
    const result = await this.db.run({ organizationId: null, userId: row.userId }, async (tx) => {
      // Conditional: of two requests with one code, only one can win.
      const used = await tx.sessionHandoff.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count !== 1) return null;
      const user = await tx.user.findUnique({
        where: { id: row.userId },
        select: { id: true, name: true, email: true, deletedAt: true },
      });
      if (!user || user.deletedAt) return null;
      // Signed out everywhere, or a new password, since the code was made: it is dead too.
      const live = await tx.refreshToken.findFirst({
        where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!live) return null;
      await this.audit.record(tx, {
        organizationId: null,
        actor: userActor(user.id),
        action: 'auth.handoff_sign_in',
        entity: 'user',
        entityId: user.id,
      });
      return {
        user: { id: user.id, name: user.name, email: user.email },
        tokens: await this.tokens.issuePair(tx, user.id),
      };
    });
    if (!result) throw Errors.unauthenticated(AGAIN);
    return result;
  }
}
