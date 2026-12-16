import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { actorFor, AuditService, userActor } from '../audit/audit.service';
import { AppError, Errors } from '../common/errors';
import { type AuthUser } from '../common/request-context';
import { translate } from '../common/i18n';
import { env } from '../config/env';
import { describeNotices, type NoticeDetails } from '../notifications/notifications.service';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { TelegramClient, TelegramError } from './telegram.client';
import {
  type CallbackQuery,
  type GroupMessage,
  TelegramGroupsService,
} from './telegram-groups.service';
import { notificationText, notificationUrl, telegramOutboundText } from './telegram.text';

const CODE_TTL_MS = 15 * 60_000;
/** A notice the bot could not send within a day is skipped rather than sent late. */
const STALE_MS = 24 * 60 * 60_000;
const BATCH = 20;

/** The parts of a Telegram update the bot reads. */
export interface TelegramUpdate {
  update_id: number;
  message?: Omit<GroupMessage, 'message_id' | 'from'> & {
    message_id?: number;
    from?: { id?: number; username?: string; first_name?: string; language_code?: string };
  };
  /** A button pressed under one of the bot's messages (decided 2026-12-03). */
  callback_query?: CallbackQuery;
  /** A post in a channel where the bot is an admin (decided 2026-12-10: store bot only). */
  channel_post?: {
    message_id: number;
    text?: string;
    caption?: string;
    chat: GroupMessage['chat'];
  };
}

const hash = (code: string) => createHash('sha256').update(code).digest('hex');

const HELP =
  'This bot sends your Haydar notifications.\n\nTo connect, open <b>Settings</b> in the Haydar app and press <b>Connect Telegram</b>.\nSend /stop to stop the messages.';

/**
 * Decided 2026-12-10 (Shokhzod): two bots. The bakery bot (TELEGRAM_BOT_TOKEN) keeps everything
 * bakery-related; the store bot (TELEGRAM_STORE_BOT_TOKEN, @Haydar_store_bot) sends notices of
 * stores, distributors and their clients.
 */
export type Bot = 'bakery' | 'store';
/** Organization types whose notices go out on the store bot. */
const STORE_TYPES = ['contractor', 'distributor'] as const;

interface Link {
  id: string;
  userId: string;
  chatId: bigint;
  username: string | null;
  linkedAt: Date;
}

/**
 * Telegram alongside the phone app (decided 2026-11-13). The bot only delivers notifications that
 * already exist in-app, each read in its recipient's own security context; it never acts on
 * business data, so it needs no permission beyond the recipient's own.
 */
@Injectable()
export class TelegramService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramService.name);
  private readonly config = env();
  private readonly clients: Record<Bot, TelegramClient | null> = {
    bakery: this.config.TELEGRAM_BOT_TOKEN
      ? new TelegramClient(this.config.TELEGRAM_BOT_TOKEN, this.config.TELEGRAM_API_URL)
      : null,
    store: this.config.TELEGRAM_STORE_BOT_TOKEN
      ? new TelegramClient(this.config.TELEGRAM_STORE_BOT_TOKEN, this.config.TELEGRAM_API_URL)
      : null,
  };
  /** The bakery bot: groups, Mini App sign-in and bakery notices (unchanged). */
  private get client(): TelegramClient | null {
    return this.clients.bakery;
  }
  private polling: AbortController[] = [];
  private sending = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly groups: TelegramGroupsService,
  ) {}

  // ------------------------------------------------------------------ account endpoints

  private username(bot: Bot): string {
    return bot === 'store'
      ? this.config.TELEGRAM_STORE_BOT_USERNAME
      : this.config.TELEGRAM_BOT_USERNAME;
  }

  /** This person's chat with one bot; each bot keeps its own table (the chat id is the same). */
  private findLink(tx: Tx, bot: Bot, where: { userId: string }) {
    return bot === 'store'
      ? tx.telegramStoreChatLink.findUnique({ where })
      : tx.telegramLink.findUnique({ where });
  }

  /**
   * Every account linked to one chat. Decided 2026-12-11 (owner): on the store bot one chat may
   * serve several accounts (a client account and a store account); on the bakery bot it is one.
   */
  private async linksOfChat(tx: Tx, bot: Bot, chatId: bigint): Promise<Link[]> {
    if (bot === 'store')
      return tx.telegramStoreChatLink.findMany({ where: { chatId }, orderBy: { linkedAt: 'asc' } });
    const one = await tx.telegramLink.findUnique({ where: { chatId } });
    return one ? [one] : [];
  }

  private deleteLink(tx: Tx, bot: Bot, id: string) {
    return bot === 'store'
      ? tx.telegramStoreChatLink.deleteMany({ where: { id } })
      : tx.telegramLink.deleteMany({ where: { id } });
  }

  async status(user: AuthUser, bot: Bot = 'bakery') {
    const link = await this.db.run({ organizationId: null, userId: user.userId }, (tx) =>
      this.findLink(tx, bot, { userId: user.userId }),
    );
    return {
      available: this.clients[bot] !== null,
      botUsername: this.username(bot),
      connected: link !== null,
      username: link?.username ?? null,
      connectedAt: link?.linkedAt ?? null,
    };
  }

  /** A one-time start link: t.me/<bot>?start=<code>. Only the hash is stored. */
  async createLink(user: AuthUser, bot: Bot = 'bakery') {
    if (!this.clients[bot]) {
      throw new AppError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'TELEGRAM_NOT_CONFIGURED',
        'Telegram is not set up on this server yet.',
      );
    }
    const code = randomBytes(18).toString('base64url');
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    await this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      await tx.telegramLinkCode.deleteMany({ where: { userId: user.userId, usedAt: null, bot } });
      await tx.telegramLinkCode.create({
        data: { userId: user.userId, codeHash: hash(code), expiresAt, bot },
      });
    });
    return { url: `https://t.me/${this.username(bot)}?start=${code}`, expiresAt };
  }

  async disconnect(user: AuthUser, bot: Bot = 'bakery'): Promise<void> {
    const removed = await this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const link = await this.findLink(tx, bot, { userId: user.userId });
      if (!link) return null;
      await this.deleteLink(tx, bot, link.id);
      await this.audit.record(tx, {
        organizationId: null,
        actor: actorFor(user),
        action: 'telegram.disconnect',
        entity: bot === 'store' ? 'telegram_store_link' : 'telegram_link',
        entityId: link.id,
        before: { username: link.username, linkedAt: link.linkedAt },
      });
      const who = await tx.user.findUnique({
        where: { id: user.userId },
        select: { locale: true },
      });
      const others = bot === 'store' ? await this.linksOfChat(tx, bot, link.chatId) : [];
      return { ...link, locale: who?.locale ?? null, othersRemain: others.length > 0 };
    });
    if (!removed) throw Errors.notFound('Telegram connection');
    await this.say(
      removed.chatId,
      removed.othersRemain
        ? 'This account was disconnected. Your other Haydar account still sends its messages here.'
        : 'Disconnected from Haydar. You will not get messages here any more.',
      bot,
      { locale: removed.locale },
    );
  }

  // ------------------------------------------------------------------ updates from Telegram

  /** Webhook calls carry the secret Telegram was given in setWebhook, one per bot. */
  verifyWebhook(secret: string | undefined, bot: Bot = 'bakery'): void {
    const expected =
      bot === 'store'
        ? this.config.TELEGRAM_STORE_WEBHOOK_SECRET
        : this.config.TELEGRAM_WEBHOOK_SECRET;
    if (!expected || !this.clients[bot]) throw Errors.notFound('Route');
    const a = Buffer.from(secret ?? '');
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b))
      throw Errors.unauthenticated('Not Telegram.');
  }

  async handleUpdate(update: TelegramUpdate, bot: Bot = 'bakery'): Promise<void> {
    // Groups, topics and their buttons are the bakery bot's only (decided 2026-12-03).
    if (bot === 'bakery' && update.callback_query)
      return this.groups.handleCallback(update.callback_query);
    // Decided 2026-12-10 (owner): distributors connect channels and groups to the store bot.
    if (bot === 'store' && update.channel_post)
      return this.groups.handleStoreMessage(update.channel_post, 'channel');
    const msg = update.message;
    if (!msg?.text) return;
    if (bot === 'store' && (msg.chat.type === 'group' || msg.chat.type === 'supergroup')) {
      if (msg.message_id === undefined) return;
      return this.groups.handleStoreMessage(
        { ...msg, message_id: msg.message_id, from: undefined },
        'group',
      );
    }
    if (bot === 'bakery' && (msg.chat.type === 'group' || msg.chat.type === 'supergroup')) {
      if (msg.message_id === undefined || msg.from?.id === undefined) return;
      return this.groups.handleMessage({
        ...msg,
        message_id: msg.message_id,
        from: { ...msg.from, id: msg.from.id },
      });
    }
    if (msg.chat.type !== 'private') return;
    const [command, arg] = msg.text.trim().split(/\s+/, 2);
    const chatId = BigInt(msg.chat.id);
    // The store bot answers in the person's language: the linked account's, else Telegram's.
    const locale = bot === 'store' ? await this.chatLocale(chatId, msg.from?.language_code) : null;
    if (command === '/start' && arg)
      return this.link(chatId, arg, msg.from?.username ?? null, bot, locale);
    if (command === '/stop') return this.stop(chatId, bot, locale);
    // The bakery bot keeps its Mini App button (prod change f1669b0).
    if (bot === 'bakery') return this.sayWithApp(chatId);
    await this.help(chatId, bot, locale);
  }

  /** /start and anything else: a button that opens the Mini App, when it has a public URL. */
  private async sayWithApp(chatId: bigint): Promise<void> {
    const url = this.config.TELEGRAM_WEBAPP_URL;
    if (!url?.startsWith('https://') || !this.client) return this.say(chatId, HELP);
    try {
      await this.client.call('sendMessage', {
        chat_id: chatId.toString(),
        text: 'Press the button below to open the bakery app. If this is your first time, sign in or create an account. After that, the app will remember you.',
        reply_markup: { inline_keyboard: [[{ text: 'Open the app', web_app: { url } }]] },
      });
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'Telegram reply failed');
    }
  }

  private async chatLocale(chatId: bigint, telegramLanguage?: string): Promise<string | null> {
    const link = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.telegramStoreChatLink.findFirst({
        where: { chatId },
        orderBy: { linkedAt: 'desc' },
        select: { user: { select: { locale: true } } },
      }),
    );
    return link?.user.locale ?? telegramLanguage?.slice(0, 2) ?? null;
  }

  /** Any other text: what the bot does, with a button to the app on the store bot. */
  private help(chatId: bigint, bot: Bot, locale: string | null = null): Promise<void> {
    return this.say(chatId, HELP, bot, {
      locale,
      url: bot === 'store' ? httpsOnly(this.config.STORE_APP_URL) : undefined,
    });
  }

  private async link(
    chatId: bigint,
    code: string,
    username: string | null,
    bot: Bot,
    locale: string | null,
  ): Promise<void> {
    const found = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.telegramLinkCode.findUnique({ where: { codeHash: hash(code) } }),
    );
    // A code made for the other bot does not work here.
    if (!found || found.usedAt || found.expiresAt < new Date() || found.bot !== bot) {
      await this.say(
        chatId,
        'This link has expired. Press <b>Connect Telegram</b> in the Haydar app again.',
        bot,
        { locale },
      );
      return;
    }
    const user = await this.db.run({ organizationId: null, userId: found.userId }, async (tx) => {
      const used = await tx.telegramLinkCode.updateMany({
        where: { id: found.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count === 0) return null;
      // One chat per person and bot. Bakery bot: a chat linked to another account moves to this
      // one. Store bot (decided 2026-12-11, owner): the chat keeps its other accounts, so a person's
      // client account and store account can both send here.
      const link =
        bot === 'store'
          ? await tx.telegramStoreChatLink.upsert({
              where: { userId: found.userId },
              create: { userId: found.userId, chatId, username },
              update: { chatId, username, linkedAt: new Date() },
            })
          : await (async () => {
              await tx.telegramLink.deleteMany({
                where: { chatId, NOT: { userId: found.userId } },
              });
              return tx.telegramLink.upsert({
                where: { userId: found.userId },
                create: { userId: found.userId, chatId, username },
                update: { chatId, username, linkedAt: new Date() },
              });
            })();
      await this.audit.record(tx, {
        organizationId: null,
        actor: userActor(found.userId),
        action: 'telegram.connect',
        entity: bot === 'store' ? 'telegram_store_link' : 'telegram_link',
        entityId: link.id,
        after: { username, linkedAt: link.linkedAt },
      });
      return tx.user.findUniqueOrThrow({
        where: { id: found.userId },
        select: { name: true, locale: true },
      });
    });
    await this.say(
      chatId,
      user
        ? 'Connected to Haydar as <b>{name}</b>. Your notifications will arrive here.\nSend /stop to stop them.'
        : 'This link was already used.',
      bot,
      {
        locale: bot === 'store' ? (user?.locale ?? locale) : null,
        vars: { name: user?.name.replace(/[<>&]/g, '') ?? '' },
      },
    );
  }

  /** /stop in the chat: every account linked to this chat stops sending here. */
  private async stop(chatId: bigint, bot: Bot, locale: string | null = null): Promise<void> {
    const links = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      this.linksOfChat(tx, bot, chatId),
    );
    if (links.length) {
      for (const link of links)
        await this.db.run({ organizationId: null, userId: link.userId }, async (tx) => {
          await this.deleteLink(tx, bot, link.id);
          await this.audit.record(tx, {
            organizationId: null,
            actor: userActor(link.userId),
            action: 'telegram.disconnect',
            entity: bot === 'store' ? 'telegram_store_link' : 'telegram_link',
            entityId: link.id,
            before: { username: link.username, linkedAt: link.linkedAt },
          });
        });
      await this.say(chatId, 'Stopped. Connect again from Settings in the Haydar app.', bot, {
        locale,
      });
      return;
    }
    await this.help(chatId, bot, locale);
  }

  private async say(
    chatId: bigint,
    text: string,
    bot: Bot = 'bakery',
    opts: { url?: string; locale?: string | null; vars?: Record<string, string> } = {},
  ): Promise<void> {
    // Bakery replies stay English as before; the store bot's are translated (decided 2026-12-10).
    const line = translate(text, bot === 'store' ? opts.locale : null, opts.vars);
    try {
      await this.clients[bot]?.sendMessage(chatId, line, opts.url);
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'Telegram reply failed');
    }
  }

  // ------------------------------------------------------------------ delivery

  get configured(): boolean {
    return this.clients.bakery !== null || this.clients.store !== null;
  }

  /**
   * Sends unsent notifications to every connected person, oldest first. Each person's rows are
   * read and marked inside their own context, so row-level security still applies.
   *
   * Decided 2026-12-10 (Shokhzod): each notice goes out on one bot, chosen by the organization it
   * belongs to: a store's or distributor's (and so their clients') on the store bot, a bakery's or
   * an account notice on the bakery bot. Without a store bot, all go on the bakery bot as before.
   * A store notice for someone not connected to the store bot waits (and is skipped after a
   * day), unless STORE_NOTICES_FALLBACK_TO_BAKERY_BOT sends it on their bakery chat.
   */
  async sendPending(now = new Date()): Promise<number> {
    if (!this.configured || this.sending) return 0;
    this.sending = true;
    let sent = 0;
    try {
      const [bakery, store] = await this.db.run({ organizationId: null, userId: null }, (tx) =>
        Promise.all([
          this.clients.bakery ? tx.telegramLink.findMany({ orderBy: { linkedAt: 'asc' } }) : [],
          this.clients.store
            ? tx.telegramStoreChatLink.findMany({ orderBy: { linkedAt: 'asc' } })
            : [],
        ]),
      );
      const people = new Map<string, { bakery?: Link; store?: Link }>();
      for (const l of bakery) people.set(l.userId, { ...people.get(l.userId), bakery: l });
      for (const l of store) people.set(l.userId, { ...people.get(l.userId), store: l });
      // Store chats that serve more than one account: their notices say which app they are for.
      const perChat = new Map<bigint, number>();
      for (const l of store) perChat.set(l.chatId, (perChat.get(l.chatId) ?? 0) + 1);
      const shared = new Set([...perChat].filter(([, n]) => n > 1).map(([id]) => id));
      for (const [userId, links] of people) {
        const result = await this.sendFor(userId, links, now, shared);
        sent += result.sent;
        if (result.rateLimited) break;
      }
    } finally {
      this.sending = false;
    }
    return sent;
  }

  /** Which notices each of this person's chats takes, as a filter on their notifications. */
  private routes(links: { bakery?: Link; store?: Link }) {
    const split = this.clients.store !== null;
    const storeOrg = { organization: { type: { in: [...STORE_TYPES] } } };
    const bakeryOrg = {
      OR: [{ organizationId: null }, { organization: { type: { notIn: [...STORE_TYPES] } } }],
    };
    const fallback = this.config.STORE_NOTICES_FALLBACK_TO_BAKERY_BOT === 'true';
    const or: object[] = [];
    if (links.bakery) {
      const since = { createdAt: { gte: links.bakery.linkedAt } };
      if (!split || (fallback && !links.store)) or.push(since);
      else or.push({ AND: [since, bakeryOrg] });
    }
    if (links.store && split)
      or.push({ AND: [{ createdAt: { gte: links.store.linkedAt } }, storeOrg] });
    return or;
  }

  private async sendFor(
    userId: string,
    links: { bakery?: Link; store?: Link },
    now: Date,
    sharedStoreChats: ReadonlySet<bigint> = new Set(),
  ): Promise<{ sent: number; rateLimited: boolean }> {
    const ctx = { organizationId: null, userId };
    const or = this.routes(links);
    if (!or.length) return { sent: 0, rateLimited: false };
    const rows = await this.db.run(ctx, (tx) =>
      tx.notification.findMany({
        where: { userId, telegramSentAt: null, OR: or },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
        include: { organization: { select: { name: true, type: true } } },
      }),
    );
    // Decided 2026-11-30: who did what (contractor, delivery day, person), as in the app.
    const details = rows.length
      ? await this.db.run(ctx, (tx) => describeNotices(tx, rows))
      : new Map<string, NoticeDetails>();
    // Phase 3: each person reads messages in their own language.
    const locale = rows.length
      ? (
          await this.db.run(ctx, (tx) =>
            tx.user.findUnique({ where: { id: userId }, select: { locale: true } }),
          )
        )?.locale
      : null;
    let sent = 0;
    const gone = new Set<Bot>();
    for (const n of rows) {
      const mark = () =>
        this.db.run(ctx, (tx) =>
          tx.notification.update({ where: { id: n.id }, data: { telegramSentAt: new Date() } }),
        );
      if (now.getTime() - n.createdAt.getTime() > STALE_MS) {
        await mark();
        continue;
      }
      const storeNotice =
        this.clients.store !== null &&
        (STORE_TYPES as readonly string[]).includes(n.organization?.type ?? '');
      // The store bot when connected there; else (only with the fallback) the bakery chat.
      const bot: Bot = storeNotice && links.store ? 'store' : 'bakery';
      const link = links[bot];
      if (!link || gone.has(bot)) continue;
      const text = notificationText(
        n.type,
        n.payload as Record<string, unknown>,
        n.organization?.name,
        locale,
        details.get(n.id),
      );
      // Decided 2026-12-11 (owner): a chat shared by a client account and a store account marks
      // each notice with the app it belongs to.
      const clientNotice = n.type.startsWith('client.');
      const label =
        bot === 'store' && sharedStoreChats.has(link.chatId)
          ? translate(clientNotice ? 'HayPay' : 'Store app', locale)
          : null;
      const outbound = telegramOutboundText(n.type, label ? `<i>${label}</i>\n${text}` : text);
      try {
        await this.clients[bot]!.sendMessage(
          link.chatId,
          outbound,
          storeNotice
            ? storeNoticeUrl(
                n.type,
                clientNotice ? this.config.CLIENT_APP_URL : this.config.STORE_APP_URL,
                n.organizationId,
              )
            : notificationUrl(n.type, this.config.WEB_APP_URL, n.organizationId),
          clientNotice ? translate('Open HayPay', locale) : undefined,
        );
        await mark();
        sent += 1;
      } catch (error) {
        if (error instanceof TelegramError && error.chatGone) {
          // The person blocked this bot: forget that chat only; the in-app notices stay.
          await this.db.run(ctx, (tx) => this.deleteLink(tx, bot, link.id));
          gone.add(bot);
          continue;
        }
        const rateLimited = error instanceof TelegramError && error.status === 429;
        if (!rateLimited)
          this.logger.warn(error instanceof Error ? error.message : 'Telegram send failed');
        return { sent, rateLimited };
      }
    }
    return { sent, rateLimited: false };
  }

  // ------------------------------------------------------------------ background work

  onModuleInit(): void {
    // Sending runs as a scheduled job (jobs/jobs.service.ts); only polling lives here.
    if (this.config.TELEGRAM_POLLING !== 'true') return;
    for (const bot of ['bakery', 'store'] as const) if (this.clients[bot]) void this.poll(bot);
  }

  onModuleDestroy(): void {
    for (const p of this.polling) p.abort();
  }

  /** Long polling for development or a server without a public URL, one loop per bot. */
  private async poll(bot: Bot): Promise<void> {
    const controller = new AbortController();
    this.polling.push(controller);
    const { signal } = controller;
    const client = this.clients[bot]!;
    let offset = 0;
    try {
      await client.call('deleteWebhook', {}, signal);
    } catch {
      // Polling still works if this fails; getUpdates reports the real problem.
    }
    while (!signal.aborted) {
      try {
        const updates = await client.call<TelegramUpdate[]>(
          'getUpdates',
          {
            offset,
            timeout: 25,
            allowed_updates: bot === 'store' ? ['message'] : ['message', 'callback_query'],
          },
          signal,
        );
        for (const u of updates) {
          offset = u.update_id + 1;
          await this.handleUpdate(u, bot).catch((error: unknown) =>
            this.logger.warn(error instanceof Error ? error.message : 'Telegram update failed'),
          );
        }
      } catch (error) {
        if (signal.aborted) return;
        this.logger.warn(error instanceof Error ? error.message : 'Telegram polling failed');
        await new Promise((r) => setTimeout(r, 5_000));
      }
    }
  }
}

/** Telegram refuses buttons to anything but https. */
function httpsOnly(url: string): string | undefined {
  return url.startsWith('https://') ? url : undefined;
}

/**
 * A store or distributor notice opens the store app's notifications, which take it to the right
 * screen (the app knows its own pages); a client notice opens the client app.
 */
export function storeNoticeUrl(
  type: string,
  appUrl: string,
  organizationId?: string | null,
): string | undefined {
  const base = httpsOnly(appUrl.replace(/\/$/, ''));
  if (!base) return undefined;
  if (type.startsWith('client.')) return base;
  const query = organizationId ? `?org=${encodeURIComponent(organizationId)}` : '';
  return `${base}/app/notifications${query}`;
}
