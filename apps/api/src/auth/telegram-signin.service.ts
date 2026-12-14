import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AuditService, userActor } from '../audit/audit.service';
import { AppError } from '../common/errors';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { type AuthResult } from './auth.service';
import { type TelegramSignInInput } from './auth.schemas';
import { verifyInitData } from './telegram-init-data';
import { TokensService } from './tokens.service';

/** Several accounts are connected to this Telegram user: the person picks one. */
export interface TelegramAccountChoice {
  accounts: { id: string; name: string; email: string | null }[];
}

const NOT_LINKED = () =>
  new AppError(
    HttpStatus.UNAUTHORIZED,
    'TELEGRAM_NOT_LINKED',
    'No Haydar account is connected to this Telegram yet. Sign in with your email.',
  );

/**
 * Decided 2026-12-13 (owner: "automatic sign in inside the Telegram bot's mini app if the user is
 * connected, but never sign up just by Telegram").
 *
 * - The launch data must carry a valid signature from one of our bots and be at most 10 minutes
 *   old (`verifyInitData`); nothing the browser says about the Telegram user is trusted.
 * - The match is on the Telegram user id, never the @username (usernames change and are reused).
 *   Connections are only ever made in a private chat with a bot, where the chat id is the user
 *   id, so `telegram_links.chat_id` and `telegram_store_chat_links.chat_id` hold it already.
 * - Only accounts already connected (bakery bot or store bot) sign in. No account is ever
 *   created here; with none connected the answer is 401 and the page shows the usual form.
 * - One chat may serve several accounts (a client account and a store account): the answer then
 *   lists them and the page asks which one, sending its id back with fresh launch data.
 * - Rate-limited with sign-in (AuthController) and audited as `auth.telegram_sign_in`.
 */
@Injectable()
export class TelegramSignInService {
  private readonly logger = new Logger(TelegramSignInService.name);
  /** Read once at start, like the bots themselves (telegram.service.ts). */
  private readonly config = env();

  constructor(
    private readonly db: DatabaseService,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
  ) {}

  async signIn(input: TelegramSignInInput): Promise<AuthResult | TelegramAccountChoice> {
    const config = this.config;
    const bots = [
      ['store', config.TELEGRAM_STORE_BOT_TOKEN],
      ['bakery', config.TELEGRAM_BOT_TOKEN],
    ] as const;
    let found: { telegramUserId: bigint; bot: 'store' | 'bakery' } | null = null;
    for (const [bot, token] of bots) {
      if (!token) continue;
      const verified = verifyInitData(input.initData, token);
      if (verified) {
        found = { telegramUserId: verified.telegramUserId, bot };
        break;
      }
    }
    if (!found)
      throw new AppError(
        HttpStatus.UNAUTHORIZED,
        'TELEGRAM_LAUNCH_INVALID',
        'Telegram could not confirm who you are. Close the app and open it again from the bot.',
      );
    const launch = found;

    const chatId = launch.telegramUserId;
    const accounts = await this.db.run({ organizationId: null, userId: null }, async (tx) => {
      const [bakery, store] = await Promise.all([
        tx.telegramLink.findMany({ where: { chatId }, select: { userId: true, linkedAt: true } }),
        tx.telegramStoreChatLink.findMany({
          where: { chatId },
          select: { userId: true, linkedAt: true },
        }),
      ]);
      const ids = [...new Set([...store, ...bakery].map((l) => l.userId))];
      if (!ids.length) return [];
      return tx.user.findMany({
        where: { id: { in: ids }, deletedAt: null },
        select: { id: true, name: true, email: true },
        orderBy: { createdAt: 'asc' },
      });
    });

    if (!accounts.length) {
      this.logger.log(`Telegram sign-in refused: no connected account (${launch.bot} bot)`);
      throw NOT_LINKED();
    }
    const chosen = input.userId
      ? accounts.find((a) => a.id === input.userId)
      : accounts.length === 1
        ? accounts[0]
        : undefined;
    if (input.userId && !chosen) throw NOT_LINKED();
    if (!chosen) return { accounts };

    const tokens = await this.db.run({ organizationId: null, userId: chosen.id }, async (tx) => {
      await this.audit.record(tx, {
        organizationId: null,
        actor: userActor(chosen.id),
        action: 'auth.telegram_sign_in',
        entity: 'user',
        entityId: chosen.id,
        after: { bot: launch.bot, telegramUserId: launch.telegramUserId.toString() },
      });
      return this.tokens.issuePair(tx, chosen.id);
    });
    this.logger.log(`Telegram sign-in: user ${chosen.id} (${launch.bot} bot)`);
    return { user: chosen, tokens };
  }
}
