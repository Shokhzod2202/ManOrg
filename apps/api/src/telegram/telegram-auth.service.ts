import { Injectable } from '@nestjs/common';
import { AuditService, userActor } from '../audit/audit.service';
import { type AuthUser } from '../common/request-context';
import { Errors } from '../common/errors';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { Prisma } from '../generated/prisma/client';
import { type TokenPair, TokensService } from '../auth/tokens.service';
import { verifyTelegramInitData } from './init-data';

export type TelegramAuthResult =
  | {
      status: 'signed_in';
      user: {
        id: string;
        name: string;
        email: string | null;
        telegramUserId: string;
      };
      tokens: TokenPair;
    }
  | {
      status: 'not_linked';
      telegram: { name: string; username: string | null };
    };

export interface TelegramLinkResult {
  status: 'linked';
  user: {
    id: string;
    name: string;
    email: string | null;
    telegramUserId: string;
  };
}

@Injectable()
/**
 * Telegram Mini App sign-in. initData is checked; a Telegram id that is already linked
 * to an account signs that person in. A first visit does not create an account: the
 * person signs in or registers with email and password, then the same initData is
 * linked to that account.
 */
export class TelegramAuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
  ) {}

  async login(initData: string): Promise<TelegramAuthResult> {
    const verified = this.verify(initData);
    const telegramUserId = BigInt(verified.user.id);
    const name = displayName(verified.user.firstName, verified.user.lastName);
    const username = verified.user.username ?? null;

    return this.db.run({ organizationId: null, userId: null }, async (tx) => {
      const user = await this.findLinkedUser(tx, telegramUserId);
      if (!user) {
        return { status: 'not_linked' as const, telegram: { name, username } };
      }
      if (user.deletedAt) throw Errors.unauthenticated('Telegram sign-in is not valid.');
      await tx.$queryRaw`SELECT set_config('app.user_id', ${user.id}, true)`;
      const ready = await this.refreshUsername(tx, user, username);
      return {
        status: 'signed_in' as const,
        user: {
          id: ready.id,
          name: ready.name,
          email: ready.email,
          telegramUserId: telegramUserId.toString(),
        },
        tokens: await this.tokens.issuePair(tx, ready.id),
      };
    });
  }

  /**
   * Connects the Telegram id inside initData to the signed-in account. The id is taken
   * from the checked payload only, never from a field the client can invent.
   */
  async link(actor: AuthUser, initData: string): Promise<TelegramLinkResult> {
    const verified = this.verify(initData);
    const telegramUserId = BigInt(verified.user.id);
    const username = verified.user.username ?? null;

    return this.db.run({ organizationId: null, userId: actor.userId }, async (tx) => {
      const current = await tx.user.findUnique({ where: { id: actor.userId } });
      if (!current || current.deletedAt) throw Errors.unauthenticated();
      if (current.telegramUserId && current.telegramUserId !== telegramUserId) {
        throw Errors.conflict(
          'ACCOUNT_ALREADY_LINKED',
          'This account is already connected to a different Telegram.',
        );
      }

      const existing = await this.findLinkedUser(tx, telegramUserId);
      if (existing && existing.id !== current.id) {
        throw Errors.conflict(
          'TELEGRAM_ALREADY_LINKED',
          'This Telegram account is already connected to a different account. Sign in with that account, or use a different Telegram.',
        );
      }

      try {
        const updated =
          current.telegramUserId === telegramUserId &&
          (current.telegramUsername ?? null) === username
            ? current
            : await tx.user.update({
                where: { id: current.id },
                data: { telegramUserId, telegramUsername: username },
              });
        await this.ensureChatLink(tx, current.id, telegramUserId, username);
        if (current.telegramUserId !== telegramUserId) {
          await this.audit.record(tx, {
            organizationId: null,
            actor: userActor(current.id),
            action: 'user.telegram_link',
            entity: 'user',
            entityId: current.id,
            after: { telegramUserId: telegramUserId.toString() },
          });
        }
        return {
          status: 'linked' as const,
          user: {
            id: updated.id,
            name: updated.name,
            email: updated.email,
            telegramUserId: telegramUserId.toString(),
          },
        };
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw Errors.conflict(
            'TELEGRAM_ALREADY_LINKED',
            'This Telegram account is already connected to a different account. Sign in with that account, or use a different Telegram.',
          );
        }
        throw error;
      }
    });
  }

  private verify(initData: string) {
    const config = env();
    if (!config.TELEGRAM_BOT_TOKEN) {
      throw Errors.unavailable('TELEGRAM_NOT_CONFIGURED', 'Telegram sign-in is not configured.');
    }
    const verified = verifyTelegramInitData(
      initData,
      config.TELEGRAM_BOT_TOKEN,
      Math.floor(Date.now() / 1000),
      config.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS,
    );
    if (!verified.ok) throw Errors.unauthenticated('Telegram sign-in is not valid.');
    return verified;
  }

  /** An account keyed by telegram_user_id, or one that connected this private chat in Settings. */
  private async findLinkedUser(tx: Tx, telegramUserId: bigint) {
    const existing = await tx.user.findUnique({ where: { telegramUserId } });
    if (existing) return existing;
    const linked = await tx.telegramLink.findUnique({
      where: { chatId: telegramUserId },
      include: { user: true },
    });
    if (!linked || linked.user.deletedAt) return null;
    if (linked.user.telegramUserId !== null && linked.user.telegramUserId !== telegramUserId) {
      return null;
    }
    if (linked.user.telegramUserId === telegramUserId) return linked.user;
    await tx.$queryRaw`SELECT set_config('app.user_id', ${linked.userId}, true)`;
    const adopted = await tx.user.update({
      where: { id: linked.userId },
      data: { telegramUserId },
    });
    await this.audit.record(tx, {
      organizationId: null,
      actor: userActor(linked.userId),
      action: 'user.telegram_adopt',
      entity: 'user',
      entityId: linked.userId,
      after: { telegramUserId: telegramUserId.toString() },
    });
    return adopted;
  }

  private async refreshUsername(
    tx: Tx,
    user: { id: string; telegramUsername: string | null; name: string; email: string | null },
    username: string | null,
  ) {
    if ((user.telegramUsername ?? null) === username) return user;
    const before = user.telegramUsername;
    const updated = await tx.user.update({
      where: { id: user.id },
      data: { telegramUsername: username },
    });
    await this.audit.record(tx, {
      organizationId: null,
      actor: userActor(user.id),
      action: 'user.update',
      entity: 'user',
      entityId: user.id,
      before: { telegramUsername: before },
      after: { telegramUsername: username },
    });
    return updated;
  }

  private async ensureChatLink(
    tx: Tx,
    userId: string,
    telegramUserId: bigint,
    username: string | null,
  ): Promise<void> {
    const existing = await tx.telegramLink.findUnique({ where: { chatId: telegramUserId } });
    if (existing) {
      if (existing.userId !== userId) {
        throw Errors.conflict(
          'TELEGRAM_ALREADY_LINKED',
          'This Telegram account is already connected to a different account. Sign in with that account, or use a different Telegram.',
        );
      }
      if ((existing.username ?? null) !== username) {
        await tx.telegramLink.update({ where: { id: existing.id }, data: { username } });
      }
      return;
    }
    await tx.telegramLink.deleteMany({ where: { userId } });
    await tx.telegramLink.create({
      data: { userId, chatId: telegramUserId, username },
    });
  }
}

function displayName(firstName: string, lastName: string | undefined): string {
  const name = [firstName, lastName]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part.length > 0)
    .join(' ')
    .slice(0, 100);
  return name.length > 0 ? name : 'Telegram user';
}
