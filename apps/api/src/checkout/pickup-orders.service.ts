import { Injectable } from '@nestjs/common';
import { actorFor, AuditService, userActor } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import type { Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  PICKUP_MAX_DAYS,
  PICKUP_MIN_MINUTES,
  type PickupAnswerInput,
  type PickupListQuery,
  type PickupOrderInput,
} from './checkout.schemas';
import { clientPrices, notifyClient, settingsFor, shownToClients } from './core';
import { memberRate } from './membership';

const OPEN = ['placed', 'ready'];
/** Open orders one client may have at one store, so nobody floods it. */
const MAX_OPEN = 5;

type Row = {
  id: string;
  organizationId: string;
  userId: string;
  status: string;
  pickupAt: Date;
  note: string | null;
  total: number;
  declineReason: string | null;
  answeredAt: Date | null;
  createdAt: Date;
  lines: { id: string; productId: string; name: string; quantity: number; unitPrice: number }[];
};

/**
 * Roadmap "Pre-order and pickup" (base version): a client orders products the store shows in
 * HayPay for a time they choose. Staff prepare it and say it is ready, or decline with a reason.
 * Nothing is paid ahead: at the store the client pays as always. An order is not a sale and moves
 * no stock. Off until an admin turns it on.
 */
@Injectable()
export class PickupOrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------------------- client side

  /** The client's own orders at every store: open ones first by pickup time, then the latest. */
  mine(userId: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      await this.assertClient(tx, userId);
      const include = { lines: { orderBy: { name: 'asc' as const } } };
      const open = await tx.pickupOrder.findMany({
        where: { userId, status: { in: OPEN } },
        orderBy: { pickupAt: 'asc' },
        include,
      });
      const done = await tx.pickupOrder.findMany({
        where: { userId, status: { notIn: OPEN } },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include,
      });
      const rows = [...open, ...done];
      const stores = await tx.organization.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.organizationId))] } },
        select: { id: true, name: true, address: true },
      });
      return {
        orders: rows.map((r) => ({
          ...present(r),
          store: stores.find((s) => s.id === r.organizationId) ?? {
            id: r.organizationId,
            name: '',
            address: null,
          },
        })),
      };
    });
  }

  place(userId: string, storeId: string, input: PickupOrderInput) {
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      await this.assertClient(tx, userId);
      const joined = await tx.storeClient.findFirst({
        where: { organizationId: storeId, userId, leftAt: null },
        select: { id: true },
      });
      if (!joined) throw Errors.notFound('Store');
      if (!(await settingsFor(tx, storeId)).pickupEnabled) {
        throw Errors.conflict('PICKUP_OFF', 'This store does not take orders for pickup.');
      }
      const now = Date.now();
      const at = new Date(input.pickupAt);
      if (at.getTime() < now + PICKUP_MIN_MINUTES * 60_000) {
        throw Errors.validation({
          pickupAt: [`Choose a time at least ${PICKUP_MIN_MINUTES} minutes from now.`],
        });
      }
      if (at.getTime() > now + PICKUP_MAX_DAYS * 86_400_000) {
        throw Errors.validation({
          pickupAt: [`Choose a time within ${PICKUP_MAX_DAYS} days.`],
        });
      }
      const open = await tx.pickupOrder.count({
        where: { organizationId: storeId, userId, status: { in: OPEN } },
      });
      if (open >= MAX_OPEN) {
        throw Errors.conflict('TOO_MANY_OPEN', 'You already have orders waiting at this store.');
      }
      const ids = input.lines.map((l) => l.productId);
      const products = await tx.product.findMany({
        where: { id: { in: ids }, organizationId: storeId, deletedAt: null },
        select: { id: true, name: true },
      });
      // A member orders at the member prices the page showed.
      const memberBp = await memberRate(tx, storeId, userId);
      const prices = await clientPrices(tx, storeId, ids, new Date(), memberBp);
      const lines = [];
      for (const l of input.lines) {
        const product = products.find((p) => p.id === l.productId);
        const price = prices.get(l.productId);
        if (!product || !price || !(await shownToClients(tx, storeId, l.productId))) {
          throw Errors.notFound('Product');
        }
        lines.push({
          productId: l.productId,
          name: product.name,
          quantity: l.quantity,
          unitPrice: price.price,
        });
      }
      const row = await tx.pickupOrder.create({
        data: {
          organizationId: storeId,
          userId,
          pickupAt: at,
          note: input.note || null,
          total: lines.reduce((n, l) => n + l.quantity * l.unitPrice, 0),
        },
      });
      await tx.pickupOrderLine.createMany({
        data: lines.map((l) => ({
          ...l,
          organizationId: storeId,
          userId,
          pickupOrderId: row.id,
        })),
      });
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: userActor(userId),
        action: 'pickup_order.place',
        entity: 'pickup_order',
        entityId: row.id,
        after: { pickupAt: at.toISOString(), total: row.total, lines, note: row.note },
      });
      await this.tellStaff(tx, storeId, { pickupOrderId: row.id });
      return { order: await this.one(tx, row.id) };
    });
  }

  /** The client changes their mind, until it is picked up or declined. */
  async cancel(userId: string, id: string) {
    const storeId = await this.storeOf(userId, id);
    return this.db.run({ organizationId: storeId, userId }, async (tx) => {
      const before = await tx.pickupOrder.findFirstOrThrow({ where: { id, userId } });
      const done = await tx.pickupOrder.updateMany({
        where: { id, userId, status: { in: OPEN } },
        data: { status: 'cancelled', version: { increment: 1 } },
      });
      if (done.count !== 1) throw closed();
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: userActor(userId),
        action: 'pickup_order.cancel',
        entity: 'pickup_order',
        entityId: id,
        before: { status: before.status },
        after: { status: 'cancelled' },
      });
      await this.tellStaff(tx, storeId, { pickupOrderId: id, cancelled: true });
      return { order: await this.one(tx, id) };
    });
  }

  /** The store and products of the client's own open order, for putting them in the basket. */
  forBasket(userId: string, id: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      const row = await tx.pickupOrder.findFirst({
        where: { id, userId },
        include: { lines: true },
      });
      if (!row) throw Errors.notFound('Pickup order');
      if (!OPEN.includes(row.status)) throw closed();
      return {
        storeId: row.organizationId,
        lines: row.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      };
    });
  }

  // -------------------------------------------------------------------------------- store side

  list(user: AuthUser, org: OrgContext, q: PickupListQuery) {
    return this.asStore(user, org, async (tx) => {
      const id = org.organizationId;
      const rows = await tx.pickupOrder.findMany({
        where: {
          organizationId: id,
          status: q.filter === 'open' ? { in: OPEN } : { notIn: OPEN },
        },
        orderBy: q.filter === 'open' ? { pickupAt: 'asc' } : { updatedAt: 'desc' },
        take: 100,
        include: { lines: { orderBy: { name: 'asc' } } },
      });
      return {
        enabled: (await settingsFor(tx, id)).pickupEnabled,
        orders: await this.named(tx, rows),
      };
    });
  }

  answer(user: AuthUser, org: OrgContext, id: string, input: PickupAnswerInput) {
    return this.asStore(user, org, async (tx) => {
      const before = await tx.pickupOrder.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Pickup order');
      const from = input.status === 'ready' ? ['placed'] : OPEN;
      const done = await tx.pickupOrder.updateMany({
        where: { id, organizationId: org.organizationId, status: { in: from } },
        data: {
          status: input.status,
          answeredById: user.userId,
          answeredAt: new Date(),
          declineReason: input.status === 'declined' ? input.reason! : null,
          version: { increment: 1 },
        },
      });
      if (done.count !== 1) throw closed();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: `pickup_order.${input.status}`,
        entity: 'pickup_order',
        entityId: id,
        before: { status: before.status },
        after: { status: input.status, reason: input.reason ?? null },
      });
      // Handing it over needs no message: the client is there.
      if (input.status !== 'collected') {
        await notifyClient(tx, org.organizationId, before.userId, 'client.pickup_order', {
          pickupOrderId: id,
          status: input.status,
          reason: input.reason ?? null,
        });
      }
      const row = await tx.pickupOrder.findUniqueOrThrow({
        where: { id },
        include: { lines: true },
      });
      return { order: (await this.named(tx, [row]))[0] };
    });
  }

  turn(user: AuthUser, org: OrgContext, enabled: boolean) {
    return this.asStore(user, org, async (tx) => {
      const organizationId = org.organizationId;
      const before = await settingsFor(tx, organizationId);
      if (before.pickupEnabled !== enabled) {
        const row = await tx.checkoutSettings.upsert({
          where: { organizationId },
          update: { pickupEnabled: enabled, version: { increment: 1 } },
          create: { organizationId, pickupEnabled: enabled },
        });
        await this.audit.record(tx, {
          organizationId,
          actor: actorFor(user),
          action: 'checkout_settings.pickup',
          entity: 'checkout_settings',
          entityId: row.id,
          before: { pickupEnabled: before.pickupEnabled },
          after: { pickupEnabled: enabled },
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

  private async assertClient(tx: Tx, userId: string) {
    const profile = await tx.clientProfile.findUnique({ where: { userId } });
    if (!profile) throw Errors.forbidden();
  }

  private storeOf(userId: string, id: string) {
    return this.db.run({ organizationId: null, userId }, async (tx) => {
      const row = await tx.pickupOrder.findFirst({
        where: { id, userId },
        select: { organizationId: true },
      });
      if (!row) throw Errors.notFound('Pickup order');
      return row.organizationId;
    });
  }

  private async one(tx: Tx, id: string) {
    const row = await tx.pickupOrder.findUniqueOrThrow({
      where: { id },
      include: { lines: { orderBy: { name: 'asc' } } },
    });
    const store = await tx.organization.findUniqueOrThrow({
      where: { id: row.organizationId },
      select: { id: true, name: true, address: true },
    });
    return { ...present(row), store };
  }

  private async named(tx: Tx, rows: Row[]) {
    const users = await tx.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
      select: { id: true, name: true },
    });
    return rows.map((r) => ({
      ...present(r),
      client: { userId: r.userId, name: users.find((u) => u.id === r.userId)?.name ?? '' },
    }));
  }

  private async tellStaff(tx: Tx, storeId: string, payload: Record<string, string | boolean>) {
    const staff = await tx.membership.findMany({
      where: { organizationId: storeId, status: 'active', removedAt: null },
      select: { userId: true },
    });
    await this.notifications.notify(tx, {
      organizationId: storeId,
      userIds: staff.map((s) => s.userId),
      type: 'checkout.pickup_order',
      payload,
    });
  }
}

const closed = () =>
  Errors.conflict('PICKUP_CLOSED', 'This pickup order was already answered or closed.');

const present = (r: Row) => ({
  id: r.id,
  status: r.status,
  pickupAt: r.pickupAt.toISOString(),
  note: r.note,
  total: r.total,
  declineReason: r.declineReason,
  answeredAt: r.answeredAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
  lines: r.lines.map((l) => ({
    id: l.id,
    productId: l.productId,
    name: l.name,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    lineTotal: l.unitPrice * l.quantity,
  })),
});
