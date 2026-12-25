import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { actorFor, AuditService, userActor } from '../audit/audit.service';
import { AppError, Errors } from '../common/errors';
import { type AuthUser, dbContext, memberCan, type OrgContext } from '../common/request-context';
import { localDate } from '../common/time';
import { env } from '../config/env';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { StorageService } from '../storage/storage.service';
import { placeOrderSchema } from '../orders/orders.schemas';
import { OrdersService } from '../orders/orders.service';
import { createLlmProvider } from '../bot/llm/factory';
import { membershipContext } from '../permissions/org-context.guard';
import { readOrderByRules, readOrderWithAi, type ReadOrder } from './order-reader';
import {
  type CatalogItem,
  groupHelp,
  matchProducts,
  orderPreview,
  parseCommand,
  parseOrder,
  t,
} from './group-text';
import { TelegramClient, TelegramError } from './telegram.client';
import { esc } from './telegram.text';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const CODE_TTL_MS = 60 * 60_000;
const DRAFT_TTL_MS = 30 * 60_000;
/** A post the bot could not send within a day is dropped rather than sent late. */
const STALE_MS = 24 * 60 * 60_000;
const BATCH = 20;

const hash = (s: string) => createHash('sha256').update(s).digest('hex');

type ChatBot = 'bakery' | 'store';
/** Decided 2026-12-10: bakeries keep the bakery bot; distributors use the store bot. */
const botOf = (org: OrgContext): ChatBot =>
  org.organizationType === 'distributor' ? 'store' : 'bakery';

/** A picture in a catalog post: its storage key and the words under it. */
export interface PostPicture {
  key: string;
  type?: string;
  caption: string;
}

/** An organization or draft id in 22 characters, so codes and buttons can carry them. */
function packId(uuid: string): string {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex').toString('base64url');
}
function unpackId(packed: string): string | null {
  if (!/^[\w-]{22}$/.test(packed)) return null;
  const hex = Buffer.from(packed, 'base64url').toString('hex');
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The languages a connected chat can have (the app's own). */
export const CHAT_LOCALES = ['en', 'ko', 'uz', 'ru'] as const;
export type ChatLocale = (typeof CHAT_LOCALES)[number];

/** The parts of a group message the bot reads. */
export interface GroupMessage {
  message_id: number;
  text?: string;
  /** The words under a photo. */
  caption?: string;
  message_thread_id?: number;
  is_topic_message?: boolean;
  chat: { id: number; type: string; title?: string };
  from?: { id: number; username?: string; first_name?: string };
}

export interface CallbackQuery {
  id: string;
  data?: string;
  from: { id: number };
  message?: { message_id: number; chat: { id: number } };
}

/** The topic a message was written in; replies in groups without topics have no topic. */
const topicOf = (m: GroupMessage) =>
  m.is_topic_message && m.message_thread_id ? m.message_thread_id : null;

/**
 * Decided 2026-12-03: the bot in Telegram groups and topics. A provider admin connects a group or
 * a topic with a one-time code, for one contractor or for all. There:
 * - the contractor's admins order with /order; each order is shown back and placed only when its
 *   sender presses Confirm, as that person, through the same order rules and permission checks
 *   as the app (the sender must have connected their own Telegram in Settings);
 * - completed, confirmed and corrected deliveries are posted.
 * The bot never deletes anything and never acts for someone who is not identified.
 */
@Injectable()
export class TelegramGroupsService implements OnModuleInit {
  private readonly logger = new Logger(TelegramGroupsService.name);
  private readonly config = env();
  private readonly client: TelegramClient | null = this.config.TELEGRAM_BOT_TOKEN
    ? new TelegramClient(this.config.TELEGRAM_BOT_TOKEN, this.config.TELEGRAM_API_URL)
    : null;
  /**
   * Decided 2026-12-10 (owner): distributors' groups, topics and channels use the store bot. It
   * only connects them and posts there (deliveries, the catalog); ordering in groups stays the
   * bakery bot's.
   */
  private readonly storeClient: TelegramClient | null = this.config.TELEGRAM_STORE_BOT_TOKEN
    ? new TelegramClient(this.config.TELEGRAM_STORE_BOT_TOKEN, this.config.TELEGRAM_API_URL)
    : null;
  private clientFor(bot: string): TelegramClient | null {
    return bot === 'store' ? this.storeClient : this.client;
  }
  private botName(bot: ChatBot): string {
    return bot === 'store'
      ? this.config.TELEGRAM_STORE_BOT_USERNAME
      : this.config.TELEGRAM_BOT_USERNAME;
  }
  private sending = false;
  /**
   * Decided 2026-12-03: the same AI model as the in-app bot reads free-text orders, at low effort
   * (a short extraction, answered while people wait in the chat). None configured: rules only.
   */
  private readonly llm = createLlmProvider({ ...this.config, LLM_EFFORT: 'low' });

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly moduleRef: ModuleRef,
    private readonly storage: StorageService,
  ) {}

  /**
   * Orders are placed through the app's own order service. Looked up when needed: importing the
   * orders module here would register its routes before others and change how paths match.
   */
  private get orders(): OrdersService {
    return this.moduleRef.get(OrdersService, { strict: false });
  }

  /** The command menu people see in groups; Telegram keeps it, so failing here is harmless. */
  onModuleInit(): void {
    if (!this.client || this.config.NODE_ENV === 'test') return;
    void this.client
      .call('setMyCommands', {
        scope: { type: 'all_group_chats' },
        commands: [
          { command: 'order', description: 'Order: one product per line, e.g. Baguette 20' },
          { command: 'help', description: 'How to order here' },
          { command: 'connect', description: 'Connect this chat with a code from Haydar' },
        ],
      })
      .catch((error: unknown) =>
        this.logger.warn(error instanceof Error ? error.message : 'setMyCommands failed'),
      );
  }

  // ------------------------------------------------------------------ admin endpoints

  /** Connected groups and topics, newest first, with the contractor they are for. */
  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.telegramChatLink.findMany({
        where: { organizationId: org.organizationId, disconnectedAt: null },
        orderBy: { linkedAt: 'desc' },
      });
      const contractorIds = [...new Set(rows.map((r) => r.contractorOrgId).filter(Boolean))];
      const names = new Map(
        (
          await tx.organization.findMany({
            where: { id: { in: contractorIds as string[] } },
            select: { id: true, name: true },
          })
        ).map((o) => [o.id, o.name]),
      );
      const bot = botOf(org);
      return {
        available: this.clientFor(bot) !== null,
        botUsername: this.botName(bot),
        items: rows.map((r) => ({
          id: r.id,
          title: r.title,
          topic: r.threadId !== null,
          kind: r.chatKind,
          deliveryEvents: r.deliveryEvents,
          version: r.version,
          contractor: r.contractorOrgId
            ? { id: r.contractorOrgId, name: names.get(r.contractorOrgId) ?? '' }
            : null,
          linkedAt: r.linkedAt,
        })),
      };
    });
  }

  /**
   * A one-time code (one hour) for /connect in a group or topic. It carries the organization, so
   * the bot finds the code inside it; only a hash of the secret part is stored.
   */
  createCode(user: AuthUser, org: OrgContext, contractorId: string | null) {
    if (org.organizationType !== 'provider' && org.organizationType !== 'distributor')
      throw Errors.forbidden();
    const chatBot = botOf(org);
    if (!this.clientFor(chatBot)) {
      throw new AppError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'TELEGRAM_NOT_CONFIGURED',
        'Telegram is not set up on this server yet.',
      );
    }
    return this.db.run(dbContext(user, org), async (tx) => {
      if (contractorId) {
        const link = await tx.contractorLink.findFirst({
          where: {
            organizationId: org.organizationId,
            contractorOrgId: contractorId,
            status: 'approved',
          },
          select: { id: true },
        });
        if (!link) throw Errors.notFound('Store');
      }
      const secret = randomBytes(18).toString('base64url');
      const code = `${packId(org.organizationId)}${secret}`;
      const expiresAt = new Date(Date.now() + CODE_TTL_MS);
      const row = await tx.telegramChatCode.create({
        data: {
          organizationId: org.organizationId,
          contractorOrgId: contractorId,
          codeHash: hash(secret),
          expiresAt,
          createdById: user.userId,
          bot: chatBot,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'telegram_group.code',
        entity: 'telegram_chat_code',
        entityId: row.id,
        after: { contractorId, expiresAt },
      });
      const bot = this.botName(chatBot);
      return {
        code,
        command: `/connect@${bot} ${code}`,
        // Opens Telegram's "add to group" screen; the bot then connects the chosen group.
        addToGroupUrl: `https://t.me/${bot}?startgroup=${code}`,
        // Decided 2026-12-10: channels only for the store bot. Add it as an admin who may post,
        // then post `/connect CODE` in the channel.
        ...(chatBot === 'store'
          ? {
              addToChannelUrl: `https://t.me/${bot}?startchannel&admin=post_messages`,
              channelCommand: `/connect ${code}`,
            }
          : {}),
        expiresAt,
      };
    });
  }

  /** Stops posts and orders in that group or topic at once; the row stays for the audit trail. */
  async disconnect(user: AuthUser, org: OrgContext, id: string): Promise<void> {
    const link = await this.db.run(dbContext(user, org), async (tx) => {
      const found = await tx.telegramChatLink.findFirst({
        where: { id, organizationId: org.organizationId, disconnectedAt: null },
      });
      if (!found) throw Errors.notFound('Telegram group');
      await tx.telegramChatLink.update({
        where: { id },
        data: { disconnectedAt: new Date(), disconnectedById: user.userId },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'telegram_group.disconnect',
        entity: 'telegram_chat_link',
        entityId: id,
        before: { title: found.title, contractorOrgId: found.contractorOrgId },
        after: { disconnected: true },
      });
      return found;
    });
    await this.say(
      link.chatId,
      link.threadId,
      t('This chat was disconnected from Haydar.', link.locale),
      link.bot,
    );
  }

  // ------------------------------------------------------------------ a store's Manual suppliers

  /**
   * Decided 2026-12-22 (owner): the Telegram groups or topics a store shares with one of its
   * Manual suppliers. The store bot posts that supplier's orders there. Store admins only.
   */
  supplierChats(user: AuthUser, org: OrgContext, supplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.customSupplier(tx, org, supplierId);
      const rows = await tx.telegramChatLink.findMany({
        where: {
          organizationId: org.organizationId,
          customSupplierId: supplierId,
          disconnectedAt: null,
        },
        orderBy: { linkedAt: 'desc' },
      });
      return {
        available: this.storeClient !== null,
        botUsername: this.config.TELEGRAM_STORE_BOT_USERNAME,
        items: rows.map((r) => ({
          id: r.id,
          title: r.title,
          topic: r.threadId !== null,
          locale: r.locale,
          version: r.version,
          linkedAt: r.linkedAt,
        })),
      };
    });
  }

  /** A one-time code (one hour) that connects a group or topic with this Manual supplier. */
  createSupplierCode(
    user: AuthUser,
    org: OrgContext,
    supplierId: string,
    locale: ChatLocale | null = null,
  ) {
    if (!this.storeClient) {
      throw new AppError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'TELEGRAM_NOT_CONFIGURED',
        'Telegram is not set up on this server yet.',
      );
    }
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.customSupplier(tx, org, supplierId);
      if (s.archivedAt)
        throw Errors.conflict('SUPPLIER_ARCHIVED', 'Bring this supplier back before connecting.');
      const secret = randomBytes(18).toString('base64url');
      const code = `${packId(org.organizationId)}${secret}`;
      const expiresAt = new Date(Date.now() + CODE_TTL_MS);
      const row = await tx.telegramChatCode.create({
        data: {
          organizationId: org.organizationId,
          customSupplierId: supplierId,
          codeHash: hash(secret),
          expiresAt,
          createdById: user.userId,
          bot: 'store',
          locale,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'telegram_group.code',
        entity: 'telegram_chat_code',
        entityId: row.id,
        after: { customSupplierId: supplierId, locale, expiresAt },
      });
      const bot = this.config.TELEGRAM_STORE_BOT_USERNAME;
      return {
        code,
        command: `/connect@${bot} ${code}`,
        addToGroupUrl: `https://t.me/${bot}?startgroup=${code}`,
        expiresAt,
      };
    });
  }

  /**
   * Decided 2026-12-26 (owner): each connected group or topic of a Manual supplier has its own
   * language, because suppliers speak different ones. The next posts use it; nothing is sent to the
   * chat about the change itself.
   */
  updateSupplierChat(
    user: AuthUser,
    org: OrgContext,
    supplierId: string,
    id: string,
    input: { version: number; locale: ChatLocale },
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const found = await tx.telegramChatLink.findFirst({
        where: {
          id,
          organizationId: org.organizationId,
          customSupplierId: supplierId,
          disconnectedAt: null,
        },
      });
      if (!found) throw Errors.notFound('Telegram group');
      const result = await tx.telegramChatLink.updateMany({
        where: { id, version: input.version },
        data: { locale: input.locale, version: { increment: 1 } },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'telegram_group.update',
        entity: 'telegram_chat_link',
        entityId: id,
        before: { locale: found.locale },
        after: { locale: input.locale },
      });
      return { id, locale: input.locale, version: input.version + 1 };
    });
  }

  /** Stops order posts in that group or topic at once; the row stays for the audit trail. */
  async disconnectSupplierChat(
    user: AuthUser,
    org: OrgContext,
    supplierId: string,
    id: string,
  ): Promise<void> {
    const link = await this.db.run(dbContext(user, org), async (tx) => {
      const found = await tx.telegramChatLink.findFirst({
        where: {
          id,
          organizationId: org.organizationId,
          customSupplierId: supplierId,
          disconnectedAt: null,
        },
      });
      if (!found) throw Errors.notFound('Telegram group');
      await tx.telegramChatLink.update({
        where: { id },
        data: { disconnectedAt: new Date(), disconnectedById: user.userId },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'telegram_group.disconnect',
        entity: 'telegram_chat_link',
        entityId: id,
        before: { title: found.title, customSupplierId: supplierId },
        after: { disconnected: true },
      });
      return found;
    });
    await this.say(
      link.chatId,
      link.threadId,
      t('This chat was disconnected from Haydar.', link.locale),
      link.bot,
    );
  }

  private async customSupplier(tx: Tx, org: OrgContext, id: string) {
    const s = await tx.customSupplier.findFirst({
      where: { id, organizationId: org.organizationId },
      select: { id: true, name: true, archivedAt: true },
    });
    if (!s) throw Errors.notFound('Supplier');
    return s;
  }

  // ------------------------------------------------------------------ messages from groups

  /**
   * Decided 2026-12-10 (owner): the store bot in a distributor's group, topic or channel only
   * connects it (/connect CODE) and explains itself; it takes no orders there.
   */
  async handleStoreMessage(msg: GroupMessage, kind: 'group' | 'channel'): Promise<void> {
    const text = msg.text ?? msg.caption;
    if (!text) return;
    // In a channel the command has no bot name; in a group it may.
    const command = parseCommand(text, this.config.TELEGRAM_STORE_BOT_USERNAME);
    if (!command) return;
    if ((command.name === 'connect' || command.name === 'start') && command.body)
      return this.connect(msg, command.body.split(/\s+/)[0]!, 'store', kind);
    if (kind === 'group' && (command.name === 'help' || command.name === 'start'))
      await this.reply(
        msg,
        t(
          'This bot posts deliveries and the catalog of a Haydar supplier. To connect this chat, make a code in Haydar: Organization → Telegram groups and channels.',
          null,
        ),
        undefined,
        'store',
      );
  }

  async handleMessage(msg: GroupMessage): Promise<void> {
    const text = msg.text ?? msg.caption;
    if (!text) return;
    const command = parseCommand(text, this.config.TELEGRAM_BOT_USERNAME);
    // Decided 2026-12-03: any other message may be an order written as usual, without /order.
    if (!command) return text.startsWith('/') ? undefined : this.freeText(msg, text);
    if ((command.name === 'connect' || command.name === 'start') && command.body)
      return this.connect(msg, command.body.split(/\s+/)[0]!);
    if (command.name === 'order') return this.order(msg, command.body);
    if (command.name === 'help' || command.name === 'start' || command.name === 'connect')
      return this.note(msg, groupHelp(this.config.TELEGRAM_BOT_USERNAME, null));
  }

  private async connect(
    msg: GroupMessage,
    code: string,
    bot: ChatBot = 'bakery',
    kind: 'group' | 'channel' = 'group',
  ): Promise<void> {
    const organizationId = unpackId(code.slice(0, 22));
    const secret = code.slice(22);
    const fail = async () => {
      await this.reply(
        msg,
        t('This code has expired. Make a new one in Haydar: Settings → Telegram groups.', null),
        undefined,
        bot,
      );
    };
    if (!organizationId || secret.length < 20 || secret.length > 40) return fail();
    const threadId = kind === 'channel' ? null : topicOf(msg);
    const result = await this.db.run({ organizationId, userId: null }, async (tx) => {
      const found = await tx.telegramChatCode.findFirst({
        where: { organizationId, codeHash: hash(secret) },
      });
      // A code works only with the bot it was made for.
      if (!found || found.usedAt || found.expiresAt < new Date() || found.bot !== bot) return null;
      const used = await tx.telegramChatCode.updateMany({
        where: { id: found.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count !== 1) return null;
      return found;
    });
    if (!result) return fail();
    // Read as the admin who made the code: names and their language.
    const linked = await this.db.run({ organizationId, userId: result.createdById }, async (tx) => {
      const admin = await tx.user.findUnique({
        where: { id: result.createdById },
        select: { locale: true },
      });
      const supplier = result.customSupplierId
        ? await tx.customSupplier.findFirst({
            where: { id: result.customSupplierId, organizationId },
            select: { name: true },
          })
        : null;
      const orgs = await tx.organization.findMany({
        where: { id: { in: [organizationId, result.contractorOrgId].filter(Boolean) as string[] } },
        select: { id: true, name: true },
      });
      const nameOf = (id: string | null) => orgs.find((o) => o.id === id)?.name ?? '';
      // One connection per group or topic: connecting again replaces the old one.
      const chatId = BigInt(msg.chat.id);
      const replaced = await tx.telegramChatLink.updateMany({
        where: { organizationId, chatId, threadId, disconnectedAt: null },
        data: { disconnectedAt: new Date(), disconnectedById: result.createdById },
      });
      const link = await tx.telegramChatLink.create({
        data: {
          organizationId,
          contractorOrgId: result.contractorOrgId,
          customSupplierId: result.customSupplierId,
          // A Manual supplier's group gets its orders only, no delivery posts.
          ...(result.customSupplierId ? { deliveryEvents: [] } : {}),
          chatId,
          threadId,
          title: msg.chat.title?.slice(0, 200) ?? null,
          locale: result.locale ?? admin?.locale ?? 'en',
          linkedById: result.createdById,
          bot,
          chatKind: kind,
        },
      });
      await this.audit.record(tx, {
        organizationId,
        actor: userActor(result.createdById),
        action: 'telegram_group.connect',
        entity: 'telegram_chat_link',
        entityId: link.id,
        after: {
          title: link.title,
          topic: threadId !== null,
          kind,
          bot,
          locale: link.locale,
          contractorOrgId: result.contractorOrgId,
          customSupplierId: result.customSupplierId,
          replaced: replaced.count,
          telegramUser: msg.from?.username ?? null,
        },
      });
      return {
        locale: link.locale,
        bakery: nameOf(organizationId),
        contractor: result.contractorOrgId ? nameOf(result.contractorOrgId) : null,
        supplier: supplier?.name ?? null,
      };
    });
    const l = linked.locale;
    if (linked.supplier) {
      await this.reply(
        msg,
        [
          t('Connected: <b>{store}</b> → <b>{supplier}</b>.', l, {
            store: esc(linked.bakery),
            supplier: esc(linked.supplier),
          }),
          t("This store's orders for this supplier are posted here.", l),
        ].join('\n'),
        undefined,
        'store',
      );
      return;
    }
    const lines = linked.contractor
      ? [
          t('Connected to <b>{bakery}</b> for <b>{contractor}</b>.', l, {
            bakery: esc(linked.bakery),
            contractor: esc(linked.contractor),
          }),
          t(
            "Here the store's admins write their orders as usual and confirm them with one tap, and its deliveries are posted.",
            l,
          ),
        ]
      : [
          t('Connected to <b>{bakery}</b>.', l, { bakery: esc(linked.bakery) }),
          t("Every store's deliveries are posted here.", l),
        ];
    if (bot === 'store') {
      await this.reply(msg, lines[0]!, undefined, 'store');
      return;
    }
    await this.note(msg, [...lines, '', t('Send /help to see how to order.', l)].join('\n'));
  }

  /**
   * Who is writing and for which contractor, with the right to order. With `loud`, a person the
   * bot cannot act for is told why; free text from them is simply ignored.
   */
  private async sender(msg: GroupMessage, loud: boolean): Promise<Sender | null> {
    if (!msg.from) return null;
    const say = async (text: string) => {
      if (loud) await this.note(msg, text);
      return null;
    };
    // Who is ordering: the app account that connected this Telegram account in Settings.
    const person = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.telegramLink.findUnique({ where: { chatId: BigInt(msg.from!.id) } }),
    );
    if (!person) {
      return say(
        t(
          'I do not know you yet. Open Haydar → Settings → Connect Telegram, then send the order again.',
          null,
        ),
      );
    }
    const userId = person.userId;
    const target = await this.findOrderLink(userId, BigInt(msg.chat.id), topicOf(msg));
    if (target === 'none') {
      return say(
        t(
          'This chat does not take your orders. A bakery admin connects it for your company in Haydar.',
          null,
        ),
      );
    }
    if (target === 'ambiguous') {
      return say(
        t('You order for more than one company here. Order in your company’s own topic.', null),
      );
    }
    const org = await membershipContext(this.db, userId, target.contractorOrgId);
    if (!org || !memberCan(org.actor, 'orders.place', org, org.worksShifts)) {
      return say(t('Only the store’s admins can order.', target.locale));
    }
    const user: AuthUser = { userId };
    const { date: defaultDate, timezone } = await this.orders.defaultDate(
      user,
      org,
      target.organizationId,
    );
    return { userId, user, org, target, defaultDate, today: localDate(timezone) };
  }

  private async order(msg: GroupMessage, body: string): Promise<void> {
    const s = await this.sender(msg, true);
    if (!s) return;
    const l = s.target.locale;
    const parsed = parseOrder(body, s.today);
    if (parsed.lines.length === 0) {
      return this.note(msg, groupHelp(this.config.TELEGRAM_BOT_USERNAME, l));
    }
    const catalog = await this.orders.catalog(s.user, s.org, s.target.organizationId);
    const matched = matchProducts(parsed.lines, catalog.items);
    const problems = [
      ...parsed.unreadable.map((p) => t('No number: {line}', l, { line: esc(p) })),
      ...matched.unknown.map((p) => t('Not found: {name}', l, { name: esc(p) })),
      ...matched.ambiguous.map((a) =>
        t('Which one? {name}: {options}', l, {
          name: esc(a.text),
          options: esc(a.options.join(', ')),
        }),
      ),
    ];
    if (problems.length || matched.lines.length === 0) {
      return this.note(msg, this.cannotOrder(problems, catalog.items, l));
    }
    await this.propose(msg, s, {
      date: parsed.date ?? s.defaultDate,
      lines: matched.lines,
      notFound: [],
      note: null,
    });
  }

  /**
   * Decided 2026-12-03: an ordinary message in a contractor's chat, read as an order when it is
   * one. Chat, greetings and messages from people who cannot order get no answer. A message
   * without any number is not read at all (no order list lacks one), which keeps the model for
   * real lists.
   */
  private async freeText(msg: GroupMessage, text: string): Promise<void> {
    if (!/\d/.test(text)) return;
    const s = await this.sender(msg, false);
    if (!s) return;
    const l = s.target.locale;
    const catalog = await this.orders.catalog(s.user, s.org, s.target.organizationId);
    if (!catalog.items.length) return;
    let read: ReadOrder | null = null;
    if (this.llm) {
      await this.typing(msg);
      read = await readOrderWithAi(this.llm, text, catalog.items, s.today, s.defaultDate).catch(
        (error: unknown) => {
          this.logger.warn(error instanceof Error ? error.message : 'Reading the order failed');
          return null;
        },
      );
    }
    read ??= readOrderByRules(text, catalog.items, s.today);
    if (!read.isOrder) return;
    if (read.lines.length === 0) {
      const problems = read.notFound.map((p) => t('Not found: {name}', l, { name: esc(p) }));
      if (problems.length) await this.note(msg, this.cannotOrder(problems, catalog.items, l));
      return;
    }
    await this.propose(msg, s, {
      date: read.date ?? s.defaultDate,
      lines: read.lines,
      notFound: read.notFound,
      note: read.note,
    });
  }

  private cannotOrder(problems: string[], catalog: CatalogItem[], l: string): string {
    const names = catalog.slice(0, 40).map((p) => esc(p.name));
    return [
      ...problems,
      '',
      t('Products you can order:', l),
      names.join(', ') || '—',
      '',
      t('Nothing was ordered. Send /order again.', l),
    ].join('\n');
  }

  /** The order shown back with Confirm and Cancel; it waits, unplaced, as a draft. */
  private async propose(
    msg: GroupMessage,
    s: Sender,
    order: {
      date: string;
      lines: { productId: string; name: string; quantity: number }[];
      notFound: string[];
      note: string | null;
    },
  ): Promise<void> {
    const { userId, target } = s;
    const l = target.locale;
    const names = await this.db.run({ organizationId: target.organizationId, userId }, (tx) =>
      tx.organization.findMany({
        where: { id: { in: [target.organizationId, target.contractorOrgId] } },
        select: { id: true, name: true },
      }),
    );
    const nameOf = (id: string) => names.find((o) => o.id === id)?.name ?? '';
    const sender = await this.db.run({ organizationId: null, userId }, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
    );
    const draft = await this.db.run({ organizationId: target.organizationId, userId }, (tx) =>
      tx.telegramOrderDraft.create({
        data: {
          organizationId: target.organizationId,
          contractorOrgId: target.contractorOrgId,
          linkId: target.linkId,
          userId,
          chatId: BigInt(msg.chat.id),
          deliveryDate: new Date(`${order.date}T00:00:00Z`),
          lines: order.lines,
          note: order.note,
          expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
        },
      }),
    );
    const key = `${packId(target.organizationId)}${packId(draft.id)}`;
    const sent = await this.reply(
      msg,
      orderPreview(
        {
          date: order.date,
          bakery: nameOf(target.organizationId),
          contractor: nameOf(target.contractorOrgId),
          sender: sender.name,
          lines: order.lines,
          notFound: order.notFound,
          note: order.note,
        },
        l,
      ),
      [
        [
          { text: `✅ ${t('Confirm', l)}`, callback_data: `y:${key}` },
          { text: `✖️ ${t('Cancel', l)}`, callback_data: `n:${key}` },
        ],
      ],
    );
    if (sent) {
      await this.db.run({ organizationId: target.organizationId, userId }, (tx) =>
        tx.telegramOrderDraft.update({ where: { id: draft.id }, data: { messageId: sent } }),
      );
    }
  }

  /**
   * The connection of this chat (the topic first, then the whole group) that takes this person's
   * orders: in a provider that approved a contractor where the person is a member, connected for
   * that contractor. Read in each provider's organization, as row-level security requires.
   */
  private async findOrderLink(
    userId: string,
    chatId: bigint,
    threadId: number | null,
  ): Promise<
    | 'none'
    | 'ambiguous'
    | {
        linkId: string;
        organizationId: string;
        contractorOrgId: string;
        locale: string;
      }
  > {
    const memberships = await this.db.run({ organizationId: null, userId }, (tx) =>
      tx.membership.findMany({
        where: { userId, status: 'active', organization: { type: 'contractor' } },
        select: { organizationId: true },
      }),
    );
    const found: {
      linkId: string;
      organizationId: string;
      contractorOrgId: string;
      locale: string;
      topic: boolean;
    }[] = [];
    for (const m of memberships) {
      const providers = await this.db.run({ organizationId: m.organizationId, userId }, (tx) =>
        tx.contractorLink.findMany({
          where: { contractorOrgId: m.organizationId, status: 'approved' },
          select: { organizationId: true },
        }),
      );
      for (const p of providers) {
        const links = await this.db.run({ organizationId: p.organizationId, userId }, (tx) =>
          tx.telegramChatLink.findMany({
            where: {
              organizationId: p.organizationId,
              chatId,
              disconnectedAt: null,
              threadId,
              // Chats for all contractors get delivery posts only.
              contractorOrgId: m.organizationId,
            },
          }),
        );
        // A topic without its own connection falls back to the whole group's.
        const all =
          links.length || threadId === null
            ? links
            : await this.db.run({ organizationId: p.organizationId, userId }, (tx) =>
                tx.telegramChatLink.findMany({
                  where: {
                    organizationId: p.organizationId,
                    chatId,
                    disconnectedAt: null,
                    threadId: null,
                    // Chats for all contractors get delivery posts only.
                    contractorOrgId: m.organizationId,
                  },
                }),
              );
        for (const l of all) {
          found.push({
            linkId: l.id,
            organizationId: p.organizationId,
            contractorOrgId: m.organizationId,
            locale: l.locale,
            topic: l.threadId !== null,
          });
        }
      }
    }
    if (found.length === 0) return 'none';
    const pick = found;
    const pairs = new Set(pick.map((f) => `${f.organizationId}:${f.contractorOrgId}`));
    if (pairs.size > 1) return 'ambiguous';
    const { linkId, organizationId, contractorOrgId, locale } = pick[0]!;
    return { linkId, organizationId, contractorOrgId, locale };
  }

  /** Confirm or Cancel under an order preview. Only the person who typed the order decides. */
  async handleCallback(cb: CallbackQuery): Promise<void> {
    const m = /^([yn]):([\w-]{22})([\w-]{22})$/.exec(cb.data ?? '');
    const organizationId = m ? unpackId(m[2]!) : null;
    const draftId = m ? unpackId(m[3]!) : null;
    if (!m || !organizationId || !draftId) return this.answer(cb.id);
    const person = await this.db.run({ organizationId: null, userId: null }, (tx) =>
      tx.telegramLink.findUnique({ where: { chatId: BigInt(cb.from.id) } }),
    );
    const draft = person
      ? await this.db.run({ organizationId, userId: person.userId }, (tx) =>
          tx.telegramOrderDraft.findFirst({ where: { id: draftId, organizationId } }),
        )
      : null;
    if (!person || !draft || draft.userId !== person.userId) {
      return this.answer(cb.id, t('Only the person who sent this order can confirm it.', null));
    }
    const link = await this.db.run({ organizationId, userId: person.userId }, (tx) =>
      tx.telegramChatLink.findUnique({ where: { id: draft.linkId }, select: { locale: true } }),
    );
    const l = link?.locale ?? 'en';
    const date = draft.deliveryDate.toISOString().slice(0, 10);
    const ctx = { organizationId, userId: person.userId };
    const settle = (from: string, to: string) =>
      this.db.run(ctx, (tx) =>
        tx.telegramOrderDraft.updateMany({
          where: { id: draft.id, status: from },
          data: { status: to },
        }),
      );
    const finish = async (text: string) => {
      await this.answer(cb.id);
      if (draft.messageId) await this.editMessage(draft.chatId, draft.messageId, text);
    };
    if (draft.status !== 'pending') {
      return this.answer(cb.id, t('This order was already answered.', l));
    }
    if (m[1] === 'n') {
      if ((await settle('pending', 'cancelled')).count !== 1)
        return this.answer(cb.id, t('This order was already answered.', l));
      return finish(`✖️ ${t('Order for {date} cancelled. Nothing was sent.', l, { date })}`);
    }
    if (draft.expiresAt < new Date()) {
      await settle('pending', 'expired');
      return finish(t('This order expired. Send /order again.', l));
    }
    // One press places it, even if the button is pressed twice.
    if ((await settle('pending', 'placing')).count !== 1)
      return this.answer(cb.id, t('This order was already answered.', l));
    const user: AuthUser = { userId: person.userId };
    const org = await membershipContext(this.db, person.userId, draft.contractorOrgId);
    if (!org || !memberCan(org.actor, 'orders.place', org, org.worksShifts)) {
      await settle('placing', 'failed');
      return finish(t('Only the store’s admins can order.', l));
    }
    const lines = (draft.lines as { productId: string; name: string; quantity: number }[]) ?? [];
    try {
      const order = await this.orders.place(
        user,
        org,
        placeOrderSchema.parse({
          providerId: organizationId,
          deliveryDate: date,
          lines: lines.map((x) => ({ productId: x.productId, quantity: x.quantity })),
        }),
      );
      await this.db.run(ctx, (tx) =>
        tx.telegramOrderDraft.update({
          where: { id: draft.id },
          data: { status: 'placed', orderId: (order as { id: string }).id },
        }),
      );
      return finish(
        [
          `✅ ${t('<b>Order placed for {date}</b>', l, { date })}`,
          ...lines.map((x) => `• ${esc(x.name)} × <b>${x.quantity}</b>`),
          ...(draft.note ? ['', `📝 ${esc(draft.note)}`] : []),
        ].join('\n'),
      );
    } catch (error) {
      await settle('placing', 'failed');
      const reason =
        error instanceof AppError && error.code === 'ORDER_EXISTS'
          ? t('There is already an order for {date}. Change it in the Haydar app.', l, { date })
          : error instanceof AppError
            ? esc(error.message)
            : t('Something went wrong. Nothing was ordered.', l);
      if (!(error instanceof AppError))
        this.logger.warn(error instanceof Error ? error.message : 'Telegram order failed');
      return finish(`⚠️ ${t('Not ordered.', l)} ${reason}`);
    }
  }

  // ------------------------------------------------------------------ delivery posts

  get configured(): boolean {
    return this.client !== null;
  }

  /** Sends waiting delivery posts, oldest first, each read in its provider's organization. */
  async sendPosts(now = new Date()): Promise<number> {
    if ((!this.client && !this.storeClient) || this.sending) return 0;
    this.sending = true;
    let sent = 0;
    try {
      const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
        tx.organization.findMany({
          // Decided 2026-12-22: stores too, for their Manual suppliers' groups.
          where: { type: { in: ['provider', 'distributor', 'contractor'] } },
          select: { id: true },
        }),
      );
      for (const o of orgs) {
        const result = await this.sendFor(o.id, now);
        sent += result.sent;
        if (result.rateLimited) break;
      }
    } finally {
      this.sending = false;
    }
    return sent;
  }

  private async sendFor(
    organizationId: string,
    now: Date,
  ): Promise<{ sent: number; rateLimited: boolean }> {
    const ctx = { organizationId, userId: null };
    const posts = await this.db.run(ctx, (tx) =>
      tx.telegramChatPost.findMany({
        where: { organizationId, sentAt: null, failedAt: null },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      }),
    );
    if (!posts.length) return { sent: 0, rateLimited: false };
    const links = new Map(
      (
        await this.db.run(ctx, (tx) =>
          tx.telegramChatLink.findMany({
            where: { id: { in: [...new Set(posts.map((p) => p.linkId))] } },
          }),
        )
      ).map((l) => [l.id, l]),
    );
    let sent = 0;
    for (const post of posts) {
      const mark = (data: { sentAt?: Date; failedAt?: Date }) =>
        this.db.run(ctx, (tx) => tx.telegramChatPost.update({ where: { id: post.id }, data }));
      const link = links.get(post.linkId);
      if (!link || link.disconnectedAt || now.getTime() - post.createdAt.getTime() > STALE_MS) {
        await mark({ failedAt: new Date() });
        continue;
      }
      const client = this.clientFor(link.bot);
      if (!client) continue;
      try {
        await this.deliver(client, link, post);
        await mark({ sentAt: new Date() });
        sent += 1;
      } catch (error) {
        if (error instanceof TelegramError && error.migrateTo) {
          // The group became a supergroup: follow it and send on the next run.
          await this.db.run(ctx, (tx) =>
            tx.telegramChatLink.update({
              where: { id: link.id },
              data: { chatId: BigInt(error.migrateTo!) },
            }),
          );
          link.chatId = BigInt(error.migrateTo);
          continue;
        }
        if (error instanceof TelegramError && error.chatGone) {
          // The bot was removed from the group: stop posting there (no one disconnected it, so
          // disconnected_by stays empty).
          await this.db.run(ctx, (tx) =>
            tx.telegramChatLink.update({
              where: { id: link.id },
              data: { disconnectedAt: new Date() },
            }),
          );
          link.disconnectedAt = new Date();
          await mark({ failedAt: new Date() });
          continue;
        }
        const rateLimited = error instanceof TelegramError && error.status === 429;
        if (rateLimited) return { sent, rateLimited };
        this.logger.warn(error instanceof Error ? error.message : 'Telegram post failed');
        // Telegram refused this post (a deleted topic, for example): do not try it forever.
        if (error instanceof TelegramError && error.status === 400)
          await mark({ failedAt: new Date() });
        return { sent, rateLimited: false };
      }
    }
    return { sent, rateLimited: false };
  }

  /**
   * One post: a catalog post's pictures first, as albums of up to ten with a name and price under
   * each, then the text (with its button). Pictures are uploaded, so they need no public address.
   */
  private async deliver(
    client: TelegramClient,
    link: { chatId: bigint; threadId: number | null; locale: string },
    post: { text: string; media: unknown; url: string | null; event: string },
  ): Promise<void> {
    const media = Array.isArray(post.media) ? (post.media as PostPicture[]) : [];
    const pictures: { bytes: Buffer; type: string; caption: string }[] = [];
    for (const m of media) {
      const bytes = await this.storage.read(m.key).catch(() => null);
      if (bytes) pictures.push({ bytes, type: m.type ?? 'image/jpeg', caption: m.caption });
    }
    for (let i = 0; i < pictures.length; i += 10)
      await client.sendAlbum(link.chatId, pictures.slice(i, i + 10), { threadId: link.threadId });
    await client.post(link.chatId, post.text, {
      threadId: link.threadId,
      ...(post.url
        ? {
            buttons: [
              [
                {
                  text: post.event.startsWith('custom_order.')
                    ? t('Open the order', link.locale)
                    : t('Open the catalog', null),
                  url: post.url,
                },
              ],
            ],
          }
        : {}),
    });
  }

  /** Decided 2026-12-10 (owner): which delivery events a connected chat gets. */
  updateLink(
    user: AuthUser,
    org: OrgContext,
    id: string,
    input: { version: number; deliveryEvents: string[] },
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const found = await tx.telegramChatLink.findFirst({
        where: { id, organizationId: org.organizationId, disconnectedAt: null },
      });
      if (!found) throw Errors.notFound('Telegram group');
      const deliveryEvents = [...new Set(input.deliveryEvents)];
      const result = await tx.telegramChatLink.updateMany({
        where: { id, version: input.version },
        data: { deliveryEvents, version: { increment: 1 } },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'telegram_group.update',
        entity: 'telegram_chat_link',
        entityId: id,
        before: { deliveryEvents: found.deliveryEvents },
        after: { deliveryEvents },
      });
      return { id, deliveryEvents, version: found.version + 1 };
    });
  }

  // ------------------------------------------------------------------ helpers

  /** Answers in the same topic, as a reply to the command. Returns the new message's id. */
  private async reply(
    msg: GroupMessage,
    text: string,
    buttons?: { text: string; callback_data: string }[][],
    bot: ChatBot = 'bakery',
  ): Promise<number | null> {
    try {
      const sent = await this.clientFor(bot)?.post(msg.chat.id, text, {
        threadId: topicOf(msg),
        replyTo: msg.message_id,
        ...(buttons ? { buttons } : {}),
      });
      return sent?.message_id ?? null;
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'Telegram reply failed');
      return null;
    }
  }

  /** "typing…" in the chat while the order is read. */
  private async typing(msg: GroupMessage): Promise<void> {
    try {
      await this.client?.call('sendChatAction', {
        chat_id: String(msg.chat.id),
        action: 'typing',
        ...(topicOf(msg) ? { message_thread_id: topicOf(msg) } : {}),
      });
    } catch {
      // Only a hint; the answer still comes.
    }
  }

  private async note(msg: GroupMessage, text: string): Promise<void> {
    await this.reply(msg, text);
  }

  private async say(
    chatId: bigint,
    threadId: number | null,
    text: string,
    bot = 'bakery',
  ): Promise<void> {
    try {
      await this.clientFor(bot)?.post(chatId, text, { threadId });
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'Telegram message failed');
    }
  }

  private async editMessage(chatId: bigint, messageId: number, text: string): Promise<void> {
    try {
      await this.client?.edit(chatId, messageId, text);
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'Telegram edit failed');
    }
  }

  private async answer(id: string, text?: string): Promise<void> {
    try {
      await this.client?.answer(id, text);
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : 'Telegram answer failed');
    }
  }
}

interface Sender {
  userId: string;
  user: AuthUser;
  org: OrgContext;
  target: { linkId: string; organizationId: string; contractorOrgId: string; locale: string };
  defaultDate: string;
  today: string;
}
