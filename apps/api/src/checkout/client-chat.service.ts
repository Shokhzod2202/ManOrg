import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import type { Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import type { ChatMessageInput, ChatPageQuery } from './checkout.schemas';
import { notifyClient } from './core';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 50;

/** Unread client messages across a store, for the Handheld checkout summary. */
export async function storeUnreadMessages(tx: Tx, storeId: string) {
  const chats = await tx.clientChat.findMany({
    where: { organizationId: storeId, lastMessageAt: { not: null } },
    select: { id: true, storeReadAt: true },
  });
  let n = 0;
  for (const c of chats) {
    n += await tx.clientMessage.count({
      where: {
        chatId: c.id,
        fromClient: true,
        ...(c.storeReadAt ? { createdAt: { gt: c.storeReadAt } } : {}),
      },
    });
  }
  return n;
}

type MessageRow = {
  id: string;
  fromClient: boolean;
  senderId: string;
  body: string;
  createdAt: Date;
};

/**
 * Decided 2026-12-10 (owner): clients and stores text each other. One conversation per client and
 * store; messages are text only and are never edited or deleted. A client writes only to a store
 * they joined; staff (checkout.chat) write only to a client of their store. Each side keeps how
 * far it has read, which gives the unread counts. Staff get a notification for a new message;
 * the client app shows unread counts on its store list and refreshes an open chat.
 */
@Injectable()
export class ClientChatService {
  constructor(
    private readonly db: DatabaseService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------------------- client side

  /** The client's conversations with the stores they joined, newest first. */
  clientChats(userId: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.clientProfile(tx, userId);
      const joined = await tx.storeClient.findMany({
        where: { userId, leftAt: null },
        select: { organizationId: true },
      });
      const ids = joined.map((j) => j.organizationId);
      const [orgs, chats] = await Promise.all([
        tx.organization.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
        tx.clientChat.findMany({ where: { userId, organizationId: { in: ids } } }),
      ]);
      const items = [];
      for (const o of orgs) {
        const c = chats.find((x) => x.organizationId === o.id);
        items.push({
          storeId: o.id,
          storeName: o.name,
          unread: c ? await this.unread(tx, c.id, false, c.clientReadAt) : 0,
          last: c?.lastMessageAt
            ? { body: c.lastPreview, mine: c.lastFromClient, createdAt: c.lastMessageAt }
            : null,
        });
      }
      items.sort((a, b) =>
        (b.last?.createdAt.toISOString() ?? '').localeCompare(
          a.last?.createdAt.toISOString() ?? '',
        ),
      );
      return { items, unread: items.reduce((n, i) => n + i.unread, 0) };
    });
  }

  clientMessages(userId: string, storeId: string, q: ChatPageQuery) {
    return this.asClient(userId, storeId, async (tx) => {
      const chat = await tx.clientChat.findUnique({
        where: { organizationId_userId: { organizationId: storeId, userId } },
      });
      const store = await tx.organization.findUniqueOrThrow({
        where: { id: storeId },
        select: { name: true },
      });
      const page = chat ? await this.page(tx, chat.id, q.before) : { rows: [], more: false };
      return {
        store: { id: storeId, name: store.name },
        items: await this.present(tx, page.rows, true),
        hasOlder: page.more,
        theyReadAt: chat?.storeReadAt ?? null,
      };
    });
  }

  clientSend(userId: string, storeId: string, input: ChatMessageInput) {
    return this.asClient(userId, storeId, async (tx) => {
      const row = await this.write(tx, storeId, userId, true, userId, input.body);
      const staff = await tx.membership.findMany({
        where: { organizationId: storeId, status: 'active', removedAt: null },
        select: { userId: true },
      });
      const me = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true },
      });
      await this.notifications.notify(tx, {
        organizationId: storeId,
        userIds: staff.map((s) => s.userId).filter((id) => id !== userId),
        type: 'checkout.chat_message',
        payload: {
          userId,
          clientName: me.name,
          preview: input.body.slice(0, 120),
        } as Prisma.InputJsonObject,
      });
      const [item] = await this.present(tx, [row], true);
      return item;
    });
  }

  clientRead(userId: string, storeId: string) {
    return this.asClient(userId, storeId, async (tx) => {
      await tx.clientChat.updateMany({
        where: { organizationId: storeId, userId },
        data: { clientReadAt: new Date() },
      });
      return { ok: true };
    });
  }

  // -------------------------------------------------------------------------------- store side

  /** The store's conversations with clients, newest first, with unread counts. */
  storeChats(user: AuthUser, org: OrgContext) {
    return this.asStore(user, org, async (tx) => {
      const chats = await tx.clientChat.findMany({
        where: { organizationId: org.organizationId, lastMessageAt: { not: null } },
        orderBy: { lastMessageAt: 'desc' },
        take: 200,
      });
      const names = await this.names(
        tx,
        chats.map((c) => c.userId),
      );
      const items = [];
      for (const c of chats) {
        items.push({
          userId: c.userId,
          clientName: names.get(c.userId) ?? '',
          unread: await this.unread(tx, c.id, true, c.storeReadAt),
          last: { body: c.lastPreview, mine: !c.lastFromClient, createdAt: c.lastMessageAt },
        });
      }
      return { items, unread: items.reduce((n, i) => n + i.unread, 0) };
    });
  }

  storeMessages(user: AuthUser, org: OrgContext, clientId: string, q: ChatPageQuery) {
    return this.asStore(user, org, async (tx) => {
      const client = await this.storeClient(tx, org.organizationId, clientId);
      const chat = await tx.clientChat.findUnique({
        where: { organizationId_userId: { organizationId: org.organizationId, userId: clientId } },
      });
      const page = chat ? await this.page(tx, chat.id, q.before) : { rows: [], more: false };
      return {
        client,
        items: await this.present(tx, page.rows, false),
        hasOlder: page.more,
        theyReadAt: chat?.clientReadAt ?? null,
      };
    });
  }

  storeSend(user: AuthUser, org: OrgContext, clientId: string, input: ChatMessageInput) {
    return this.asStore(user, org, async (tx) => {
      const client = await this.storeClient(tx, org.organizationId, clientId);
      if (client.left) {
        throw Errors.conflict('CLIENT_LEFT', 'This client left your store.');
      }
      const row = await this.write(
        tx,
        org.organizationId,
        clientId,
        false,
        user.userId,
        input.body,
      );
      await notifyClient(tx, org.organizationId, clientId, 'client.chat_message', {
        preview: input.body.slice(0, 120),
      });
      const [item] = await this.present(tx, [row], false);
      return item;
    });
  }

  storeRead(user: AuthUser, org: OrgContext, clientId: string) {
    return this.asStore(user, org, async (tx) => {
      await this.storeClient(tx, org.organizationId, clientId);
      await tx.clientChat.updateMany({
        where: { organizationId: org.organizationId, userId: clientId },
        data: { storeReadAt: new Date() },
      });
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------------------------- helpers

  private async write(
    tx: Tx,
    storeId: string,
    clientId: string,
    fromClient: boolean,
    senderId: string,
    body: string,
  ) {
    const now = new Date();
    const chat = await tx.clientChat.upsert({
      where: { organizationId_userId: { organizationId: storeId, userId: clientId } },
      create: { organizationId: storeId, userId: clientId },
      update: {},
    });
    const row = await tx.clientMessage.create({
      data: {
        organizationId: storeId,
        userId: clientId,
        chatId: chat.id,
        fromClient,
        senderId,
        body,
      },
    });
    // Writing means the writer has read everything before it.
    await tx.clientChat.update({
      where: { id: chat.id },
      data: {
        lastMessageAt: row.createdAt,
        lastPreview: body.slice(0, 120),
        lastFromClient: fromClient,
        ...(fromClient ? { clientReadAt: now } : { storeReadAt: now }),
      },
    });
    return row;
  }

  private async page(tx: Tx, chatId: string, before?: string) {
    const rows = await tx.clientMessage.findMany({
      where: { chatId, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: PAGE + 1,
    });
    return { rows: rows.slice(0, PAGE).reverse(), more: rows.length > PAGE };
  }

  /** Messages from the other side after `since`. */
  private unread(tx: Tx, chatId: string, fromClient: boolean, since: Date | null) {
    return tx.clientMessage.count({
      where: { chatId, fromClient, ...(since ? { createdAt: { gt: since } } : {}) },
    });
  }

  /** `forClient`: whose screen it is, so `mine` means the reader's own message. */
  private async present(tx: Tx, rows: MessageRow[], forClient: boolean) {
    const names = await this.names(
      tx,
      rows.filter((r) => !r.fromClient).map((r) => r.senderId),
    );
    return rows.map((r) => ({
      id: r.id,
      body: r.body,
      mine: r.fromClient === forClient,
      fromClient: r.fromClient,
      // The client sees "the store"; staff see which of them wrote.
      senderName: r.fromClient || forClient ? null : (names.get(r.senderId) ?? null),
      createdAt: r.createdAt,
    }));
  }

  private async names(tx: Tx, ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const rows = await tx.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async clientProfile(tx: Tx, userId: string) {
    const p = await tx.clientProfile.findUnique({ where: { userId }, select: { userId: true } });
    if (!p) throw Errors.forbidden('This is for client accounts. Sign up as a client to shop.');
  }

  private asClient<T>(userId: string, storeId: string, fn: (tx: Tx) => Promise<T>) {
    if (!UUID.test(storeId)) throw Errors.notFound('Store');
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      await this.clientProfile(tx, userId);
      const sc = await tx.storeClient.findFirst({
        where: { organizationId: storeId, userId, leftAt: null },
        select: { id: true },
      });
      if (!sc) throw Errors.notFound('Store');
      return fn(tx);
    });
  }

  private asStore<T>(user: AuthUser, org: OrgContext, fn: (tx: Tx) => Promise<T>) {
    if (org.organizationType !== 'contractor') {
      throw Errors.forbidden('Handheld checkout is for stores.');
    }
    return this.db.run(dbContext(user, org), fn);
  }

  /** A client of this store (joined at some time), or 404. */
  private async storeClient(tx: Tx, storeId: string, clientId: string) {
    const sc = await tx.storeClient.findFirst({
      where: { organizationId: storeId, userId: clientId },
      orderBy: { joinedAt: 'desc' },
      select: { leftAt: true },
    });
    if (!sc) throw Errors.notFound('Client');
    const u = await tx.user.findUniqueOrThrow({
      where: { id: clientId },
      select: { name: true },
    });
    return { userId: clientId, name: u.name, left: sc.leftAt !== null };
  }
}
