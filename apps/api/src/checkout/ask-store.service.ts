import { Injectable } from '@nestjs/common';
import { actorFor, AuditService, userActor } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import type { Tx } from '../database/prisma-client';
import { fold } from '../market/search-text';
import { StorageService } from '../storage/storage.service';
import { askScore, askWords } from './ask-words';
import type {
  ItemRequestAnswerInput,
  ItemRequestInput,
  ItemRequestListQuery,
} from './checkout.schemas';
import { clientPrices, notifyClient, settingsFor } from './core';
import { memberRate } from './membership';

/** Products in one answer, so nobody reads a whole price list with a few questions. */
const MAX_FOUND = 5;
const MAX_MORE = 3;
/** Things one client may have asked a store for and not heard back about. */
const MAX_OPEN = 10;
/** "Bought together" needs at least this many purchases, over this many days. */
const MIN_TOGETHER = 2;
const TOGETHER_DAYS = 180;
const SOLD_DAYS = 28;

/** in_stock, out (it was in stock before), or ask_staff when the store never recorded its stock. */
type Availability = 'in_stock' | 'out' | 'ask_staff';

/**
 * Roadmap "Store AI for shoppers", base version: a shopper asks in their own words whether the store
 * has something. The answer comes only from the store's own products, prices, stock and sales; when
 * they do not say, the answer says so. Stock is never told as a number. Off until the store turns it
 * on, and only for signed-in clients of the store.
 */
@Injectable()
export class AskStoreService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  // ------------------------------------------------------------------------------- client side

  ask(userId: string, storeId: string, q: string) {
    return this.asClient(userId, storeId, async (tx) => {
      const words = askWords(q);
      const products = await tx.product.findMany({
        where: { organizationId: storeId, deletedAt: null, hidden: false, sellingStoppedAt: null },
        select: { id: true, name: true, typeId: true },
        orderBy: { name: 'asc' },
      });
      const scored = products
        .map((p) => ({ ...p, score: askScore(words, p.name) }))
        .filter((p) => p.score > 0);
      // Names with every word; with none, the closest ones, said to be only close.
      const exact = scored.filter((p) => p.score === 1);
      const top = Math.max(0, ...scored.map((p) => p.score));
      const near = exact.length ? exact : scored.filter((p) => p.score === top);
      const stock = await this.stock(
        tx,
        storeId,
        products.map((p) => p.id),
      );
      const order = { in_stock: 0, ask_staff: 1, out: 2 };
      const found = near
        .sort((a, b) => order[stock(a.id)] - order[stock(b.id)] || a.name.length - b.name.length)
        .slice(0, MAX_FOUND);

      // Nothing on the shelf: others of the same type that are, best sellers first.
      const types = new Set(found.map((f) => f.typeId).filter(Boolean));
      const instead =
        found.length && !found.some((f) => stock(f.id) === 'in_stock')
          ? await this.bestSellers(
              tx,
              storeId,
              products.filter(
                (p) =>
                  p.typeId &&
                  types.has(p.typeId) &&
                  !found.some((f) => f.id === p.id) &&
                  stock(p.id) === 'in_stock',
              ),
            )
          : [];
      const together = exact.length
        ? await this.together(
            tx,
            storeId,
            found[0]!.id,
            products.filter((p) => !found.some((f) => f.id === p.id) && stock(p.id) === 'in_stock'),
          )
        : [];
      const show = await this.cards(tx, storeId, userId, [...found, ...instead, ...together]);
      return {
        match: exact.length ? 'found' : found.length ? 'close' : 'none',
        more: Math.max(0, near.length - found.length),
        items: found.map((p) => ({ ...show(p), availability: stock(p.id) })),
        instead: instead.map((p) => ({ ...show(p), availability: 'in_stock' as const })),
        together: together.map((p) => ({ ...show(p), availability: 'in_stock' as const })),
      };
    });
  }

  /** What this client asked the store for: open first, then the latest answers. */
  mine(userId: string, storeId: string) {
    return this.asClient(userId, storeId, async (tx) => {
      const rows = await tx.itemRequest.findMany({
        where: { organizationId: storeId, userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      return { requests: rows.map(present) };
    });
  }

  request(userId: string, storeId: string, input: ItemRequestInput) {
    return this.asClient(userId, storeId, async (tx) => {
      let text = input.text;
      if (input.productId) {
        const p = await tx.product.findFirst({
          where: { id: input.productId, organizationId: storeId, deletedAt: null, hidden: false },
          select: { name: true },
        });
        if (!p) throw Errors.notFound('Product');
        text = p.name;
      }
      const open = await tx.itemRequest.findMany({
        where: { organizationId: storeId, userId, status: 'open' },
      });
      const same = open.find((r) =>
        input.productId ? r.productId === input.productId : fold(r.text) === fold(text),
      );
      if (same) return { request: present(same) };
      if (open.length >= MAX_OPEN) {
        throw Errors.conflict(
          'TOO_MANY_OPEN',
          'The store has not answered your other requests yet.',
        );
      }
      const row = await tx.itemRequest.create({
        data: { organizationId: storeId, userId, text, productId: input.productId ?? null },
      });
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: userActor(userId),
        action: 'item_request.create',
        entity: 'item_request',
        entityId: row.id,
        after: { text, productId: row.productId },
      });
      return { request: present(row) };
    });
  }

  // -------------------------------------------------------------------------------- store side

  /** The same thing asked by several clients is one line, the most wanted first. */
  list(user: AuthUser, org: OrgContext, q: ItemRequestListQuery) {
    return this.asStore(user, org, async (tx) => {
      const organizationId = org.organizationId;
      const rows = await tx.itemRequest.findMany({
        where: { organizationId, status: q.filter === 'open' ? 'open' : { not: 'open' } },
        orderBy: q.filter === 'open' ? { createdAt: 'asc' } : { answeredAt: 'desc' },
        take: q.filter === 'open' ? 1000 : 100,
      });
      const groups = new Map<string, typeof rows>();
      for (const r of rows) {
        const what = r.productId ?? fold(r.text);
        const key =
          q.filter === 'open' ? what : `${what}|${r.status}|${r.answeredAt?.toISOString() ?? ''}`;
        groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      const stock = await this.stock(
        tx,
        organizationId,
        rows.flatMap((r) => r.productId ?? []),
      );
      const items = [...groups.values()].map((g) => ({
        ids: g.map((r) => r.id),
        text: g[0]!.text,
        productId: g[0]!.productId,
        inStock: g[0]!.productId ? stock(g[0]!.productId) === 'in_stock' : false,
        clients: new Set(g.map((r) => r.userId)).size,
        firstAskedAt: g
          .map((r) => r.createdAt)
          .sort((a, b) => a.getTime() - b.getTime())[0]!
          .toISOString(),
        status: g[0]!.status,
        note: g[0]!.answerNote,
        answeredAt: g[0]!.answeredAt?.toISOString() ?? null,
      }));
      if (q.filter === 'open') items.sort((a, b) => b.clients - a.clients);
      return { enabled: (await settingsFor(tx, organizationId)).askEnabled, items };
    });
  }

  answer(user: AuthUser, org: OrgContext, input: ItemRequestAnswerInput) {
    return this.asStore(user, org, async (tx) => {
      const organizationId = org.organizationId;
      const rows = await tx.itemRequest.findMany({
        where: { id: { in: input.ids }, organizationId },
      });
      if (rows.length !== new Set(input.ids).size) throw Errors.notFound('Request');
      // One already answered by someone else keeps that answer; its client is not told twice.
      const open = rows.filter((r) => r.status === 'open');
      const note = input.note ?? null;
      const answeredAt = new Date();
      const done = await tx.itemRequest.updateMany({
        where: { id: { in: open.map((r) => r.id) }, organizationId, status: 'open' },
        data: { status: input.status, answerNote: note, answeredById: user.userId, answeredAt },
      });
      if (!done.count || done.count !== open.length) {
        throw Errors.conflict('ALREADY_ANSWERED', 'This request was already answered.');
      }
      for (const r of open) {
        await this.audit.record(tx, {
          organizationId,
          actor: actorFor(user),
          action: `item_request.${input.status}`,
          entity: 'item_request',
          entityId: r.id,
          before: { status: 'open' },
          after: { status: input.status, note },
        });
        await notifyClient(tx, organizationId, r.userId, 'client.item_request', {
          itemRequestId: r.id,
          status: input.status,
          text: r.text,
          note,
        });
      }
      return { answered: open.length };
    });
  }

  turn(user: AuthUser, org: OrgContext, enabled: boolean) {
    return this.asStore(user, org, async (tx) => {
      const organizationId = org.organizationId;
      const before = await settingsFor(tx, organizationId);
      if (before.askEnabled !== enabled) {
        const row = await tx.checkoutSettings.upsert({
          where: { organizationId },
          update: { askEnabled: enabled, version: { increment: 1 } },
          create: { organizationId, askEnabled: enabled },
        });
        await this.audit.record(tx, {
          organizationId,
          actor: actorFor(user),
          action: 'checkout_settings.ask',
          entity: 'checkout_settings',
          entityId: row.id,
          before: { askEnabled: before.askEnabled },
          after: { askEnabled: enabled },
        });
      }
      return { enabled };
    });
  }

  // ------------------------------------------------------------------------------------ helpers

  private asStore<T>(user: AuthUser, org: OrgContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    if (org.organizationType !== 'contractor') throw Errors.forbidden();
    return this.db.run(dbContext(user, org), fn);
  }

  private asClient<T>(userId: string, storeId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      if (!(await tx.clientProfile.findUnique({ where: { userId } }))) throw Errors.forbidden();
      const joined = await tx.storeClient.findFirst({
        where: { organizationId: storeId, userId, leftAt: null },
        select: { id: true },
      });
      if (!joined) throw Errors.notFound('Store');
      if (!(await settingsFor(tx, storeId)).askEnabled) {
        throw Errors.conflict('ASK_OFF', 'This store does not answer questions here.');
      }
      return fn(tx);
    });
  }

  private async stock(tx: Tx, organizationId: string, ids: string[]) {
    const productId = { in: [...new Set(ids)] };
    const lots = await tx.stockLot.groupBy({
      by: ['productId'],
      where: { organizationId, productId },
      _sum: { quantity: true },
    });
    const moved = await tx.stockMovement.groupBy({
      by: ['productId'],
      where: {
        organizationId,
        productId,
        kind: { in: ['receive', 'count', 'adjust', 'transfer_in'] },
      },
    });
    const have = new Map(lots.map((l) => [l.productId, l._sum.quantity ?? 0]));
    const known = new Set(moved.map((m) => m.productId));
    return (id: string): Availability =>
      (have.get(id) ?? 0) > 0 ? 'in_stock' : known.has(id) ? 'out' : 'ask_staff';
  }

  private async bestSellers<P extends { id: string }>(tx: Tx, organizationId: string, from: P[]) {
    if (!from.length) return [];
    const sold = await tx.stockMovement.groupBy({
      by: ['productId'],
      where: {
        organizationId,
        productId: { in: from.map((p) => p.id) },
        kind: 'sale',
        createdAt: { gte: new Date(Date.now() - SOLD_DAYS * 86_400_000) },
      },
      _sum: { quantity: true },
    });
    // A sale is a negative movement.
    const units = new Map(sold.map((s) => [s.productId, -(s._sum.quantity ?? 0)]));
    return [...from]
      .sort((a, b) => (units.get(b.id) ?? 0) - (units.get(a.id) ?? 0))
      .slice(0, MAX_MORE);
  }

  /** What clients of this store paid for in the same purchase, only as a product, never who. */
  private async together<P extends { id: string }>(
    tx: Tx,
    organizationId: string,
    productId: string,
    from: P[],
  ) {
    const since = new Date(Date.now() - TOGETHER_DAYS * 86_400_000);
    const withIt = await tx.clientPurchaseLine.findMany({
      where: {
        organizationId,
        productId,
        createdAt: { gte: since },
        purchase: { status: { in: ['paid', 'checked'] } },
      },
      select: { purchaseId: true },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    if (withIt.length < MIN_TOGETHER) return [];
    const lines = await tx.clientPurchaseLine.findMany({
      where: {
        organizationId,
        purchaseId: { in: [...new Set(withIt.map((l) => l.purchaseId))] },
        productId: { not: productId },
      },
      select: { purchaseId: true, productId: true },
    });
    const times = new Map<string, Set<string>>();
    for (const l of lines)
      times.set(l.productId, (times.get(l.productId) ?? new Set()).add(l.purchaseId));
    return from
      .filter((p) => (times.get(p.id)?.size ?? 0) >= MIN_TOGETHER)
      .sort((a, b) => times.get(b.id)!.size - times.get(a.id)!.size)
      .slice(0, MAX_MORE);
  }

  private async cards(
    tx: Tx,
    storeId: string,
    userId: string,
    list: { id: string; name: string }[],
  ) {
    const ids = list.map((p) => p.id);
    const memberBp = await memberRate(tx, storeId, userId);
    const prices = await clientPrices(tx, storeId, ids, new Date(), memberBp);
    const pictures = await tx.product.findMany({
      where: { organizationId: storeId, id: { in: ids } },
      select: { id: true, imageUrl: true, shelf: true },
    });
    // Owner, 2027-01-01: where it stands, once the store keeps its shelves.
    const { shelvesOn } = await tx.organization.findUniqueOrThrow({
      where: { id: storeId },
      select: { shelvesOn: true },
    });
    const shelf = new Map(pictures.map((x) => [x.id, shelvesOn ? x.shelf : null]));
    const url = new Map<string, string | null>();
    for (const x of pictures)
      url.set(x.id, x.imageUrl ? await this.storage.signedUrl(x.imageUrl) : null);
    return (p: { id: string; name: string }) => {
      const price = prices.get(p.id);
      return {
        productId: p.id,
        name: p.name,
        imageUrl: url.get(p.id) ?? null,
        price: price?.price ?? null,
        was: price?.was ?? null,
        shelf: shelf.get(p.id) ?? null,
      };
    };
  }
}

const present = (r: {
  id: string;
  text: string;
  productId: string | null;
  status: string;
  answerNote: string | null;
  answeredAt: Date | null;
  createdAt: Date;
}) => ({
  id: r.id,
  text: r.text,
  productId: r.productId,
  status: r.status,
  note: r.answerNote,
  answeredAt: r.answeredAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});
