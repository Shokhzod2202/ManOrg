import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { hashPassword, verifyPassword } from '../auth/password';
import { Errors } from '../common/errors';
import { type AuthUser } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { type UpdateMeInput } from './me.schemas';

@Injectable()
export class MeService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  get(user: AuthUser) {
    return this.db.run({ organizationId: null, userId: user.userId }, (tx) =>
      this.load(tx, user.userId),
    );
  }

  async update(user: AuthUser, input: UpdateMeInput) {
    const newHash = input.password ? await hashPassword(input.password) : undefined;
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const current = await tx.user.findUnique({ where: { id: user.userId } });
      if (!current || current.deletedAt) throw Errors.unauthenticated();
      const credentialChange =
        (input.email !== undefined && input.email !== current.email) ||
        input.password !== undefined;
      if (credentialChange) {
        if (current.passwordHash) {
          if (
            input.currentPassword === undefined ||
            !(await verifyPassword(current.passwordHash, input.currentPassword))
          ) {
            throw Errors.validation({ currentPassword: ['Your current password is incorrect.'] });
          }
        } else if (input.currentPassword !== undefined) {
          throw Errors.validation({
            currentPassword: [
              'This account has no password yet. Leave the current password empty.',
            ],
          });
        }
      }
      if (input.email && input.email !== current.email) {
        const taken = await tx.user.findUnique({
          where: { email: input.email },
          select: { id: true },
        });
        if (taken)
          throw Errors.conflict('EMAIL_TAKEN', 'An account with this email already exists.');
      }
      const updated = await tx.user.update({
        where: { id: user.userId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.locale !== undefined ? { locale: input.locale } : {}),
          ...(input.preferences !== undefined
            ? { preferences: { ...readPreferences(current.preferences), ...input.preferences } }
            : {}),
          ...(newHash ? { passwordHash: newHash } : {}),
        },
      });
      if (newHash) {
        // A new password signs out every other session.
        await tx.refreshToken.updateMany({
          where: { userId: user.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await this.audit.record(tx, {
        organizationId: null,
        actor: actorFor(user),
        action: 'user.update',
        entity: 'user',
        entityId: user.userId,
        before: {
          name: current.name,
          email: current.email,
          locale: current.locale,
          preferences: current.preferences,
        },
        after: {
          name: updated.name,
          email: updated.email,
          locale: updated.locale,
          preferences: updated.preferences,
          ...(newHash ? { passwordChanged: true } : {}),
        },
      });
      return this.load(tx, user.userId);
    });
  }

  private async load(tx: Tx, userId: string) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      include: {
        memberships: {
          where: { status: { in: ['pending', 'active', 'rejected'] } },
          orderBy: { createdAt: 'desc' },
          include: { organization: { select: { id: true, name: true, type: true } } },
        },
      },
    });
    if (!user || user.deletedAt) throw Errors.unauthenticated();
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      telegramUserId: user.telegramUserId?.toString() ?? null,
      telegramUsername: user.telegramUsername,
      locale: user.locale,
      preferences: readPreferences(user.preferences),
      memberships: user.memberships.map((m) => ({
        id: m.id,
        role: m.role,
        status: m.status,
        organization: m.organization,
      })),
    };
  }
}

/** Stored preferences with defaults: the orders view starts as the product list. */
function readPreferences(stored: unknown): {
  ordersView: 'list' | 'matrix' | 'products';
  arrivalPrompt: boolean;
} {
  const p = (stored ?? {}) as { ordersView?: unknown; arrivalPrompt?: unknown };
  return {
    ordersView:
      p.ordersView === 'list' || p.ordersView === 'matrix' || p.ordersView === 'products'
        ? p.ordersView
        : 'products',
    arrivalPrompt: p.arrivalPrompt !== false,
  };
}
