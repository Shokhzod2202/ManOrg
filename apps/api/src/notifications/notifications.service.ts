import { Injectable } from '@nestjs/common';
import { type AuthUser } from '../common/request-context';
import { Errors } from '../common/errors';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { orgPeople } from '../common/memberships';
import { type Prisma } from '../generated/prisma/client';

export interface NotifyInput {
  organizationId: string;
  userIds: string[];
  type: string;
  payload: Prisma.InputJsonObject;
  /** Same key for the same user is sent once. */
  dedupeKey?: string;
}

/**
 * Decided 2026-11-30: the specifics of a notice, looked up when it is read, so even older notices
 * say who did what: the person who acted, the contractor, the delivery date and the product or
 * item it is about. Any of them may be missing.
 */
export interface NoticeDetails {
  by: string | null;
  contractor: string | null;
  provider: string | null;
  deliveryDate: string | null;
  item: string | null;
}

type Row = { id: string; organizationId: string | null; type: string; payload: unknown };
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const isoDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * In-app notifications (spec section 9). Rows are written in the caller's transaction; delivery
 * to Telegram and phones reads from here once those channels exist (decided 2026-11-13).
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly db: DatabaseService) {}

  async notify(tx: Tx, input: NotifyInput): Promise<void> {
    const userIds = [...new Set(input.userIds)];
    if (userIds.length === 0) return;
    await tx.notification.createMany({
      data: userIds.map((userId) => ({
        organizationId: input.organizationId,
        userId,
        type: input.type,
        payload: input.payload,
        dedupeKey: input.dedupeKey ?? null,
      })),
      skipDuplicates: true,
    });
  }

  /** Everyone with an active admin membership. */
  async admins(tx: Tx, organizationId: string): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: { organizationId, status: 'active', role: 'admin' },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  list(user: AuthUser, unreadOnly: boolean) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const rows = await tx.notification.findMany({
        where: { userId: user.userId, ...(unreadOnly ? { readAt: null } : {}) },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      const details = await this.describe(tx, rows);
      return {
        items: rows.map((n) => ({
          id: n.id,
          organizationId: n.organizationId,
          type: n.type,
          payload: n.payload,
          details: details.get(n.id) ?? null,
          readAt: n.readAt,
          createdAt: n.createdAt,
        })),
        nextCursor: null,
      };
    });
  }

  markRead(user: AuthUser, id: string) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const result = await tx.notification.updateMany({
        where: { id, userId: user.userId, readAt: null },
        data: { readAt: new Date() },
      });
      if (result.count === 0) {
        const exists = await tx.notification.findFirst({
          where: { id, userId: user.userId },
          select: { id: true },
        });
        if (!exists) throw Errors.notFound('Notification');
      }
    });
  }

  /** Decided 2026-11-30: back to unread, like an e-mail inbox. */
  markUnread(user: AuthUser, id: string) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const exists = await tx.notification.findFirst({
        where: { id, userId: user.userId },
        select: { id: true },
      });
      if (!exists) throw Errors.notFound('Notification');
      await tx.notification.updateMany({
        where: { id, userId: user.userId },
        data: { readAt: null },
      });
    });
  }

  /** Decided 2026-11-30: every unread notice of the caller, in every organization, read now. */
  markAllRead(user: AuthUser) {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const result = await tx.notification.updateMany({
        where: { userId: user.userId, readAt: null },
        data: { readAt: new Date() },
      });
      return { marked: result.count };
    });
  }

  /**
   * Who did what, for each notice: read from the order, delivery, payment, application or task
   * the notice points at, in the notice's own organization.
   */
  describe(tx: Tx, rows: Row[]): Promise<Map<string, NoticeDetails>> {
    return describeNotices(tx, rows);
  }
}

/**
 * Who did what, for each notice: read from the order, delivery, payment, application or task
 * the notice points at, in the notice's own organization.
 */
export async function describeNotices(tx: Tx, rows: Row[]): Promise<Map<string, NoticeDetails>> {
  const out = new Map<string, NoticeDetails>();
  const byOrg = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.organizationId) continue;
    byOrg.set(r.organizationId, [...(byOrg.get(r.organizationId) ?? []), r]);
  }
  const p = (r: Row) => (r.payload ?? {}) as Record<string, unknown>;
  const ids = (list: Row[], key: string) => [
    ...new Set(list.map((r) => str(p(r)[key])).filter((x): x is string => Boolean(x))),
  ];
  for (const [orgId, list] of byOrg) {
    await switchOrganization(tx, orgId);
    const [orders, deliveries, orderRequests, deliveryRequests, payments, ingredientOrders] =
      await Promise.all([
        tx.order.findMany({
          where: { id: { in: ids(list, 'orderId') } },
          select: {
            id: true,
            organizationId: true,
            contractorOrgId: true,
            deliveryDate: true,
            placedById: true,
          },
        }),
        tx.delivery.findMany({
          where: { id: { in: ids(list, 'deliveryId') } },
          select: { id: true, organizationId: true, contractorOrgId: true, deliveryDate: true },
        }),
        tx.orderChangeRequest.findMany({
          where: { id: { in: ids(list, 'requestId') } },
          select: { id: true, requestedById: true },
        }),
        tx.deliveryChangeRequest.findMany({
          where: {
            OR: [
              { id: { in: ids(list, 'requestId') } },
              { deliveryId: { in: ids(list, 'deliveryId') } },
            ],
          },
          select: {
            id: true,
            deliveryId: true,
            requestedById: true,
            decidedById: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        }),
        tx.payment.findMany({
          where: { id: { in: ids(list, 'paymentId') } },
          select: {
            id: true,
            organizationId: true,
            contractorOrgId: true,
            submittedById: true,
            reviewedById: true,
          },
        }),
        tx.ingredientOrder.findMany({
          where: { id: { in: ids(list, 'ingredientOrderId') } },
          select: {
            id: true,
            requestedById: true,
            fulfilledById: true,
            ingredient: { select: { name: true } },
          },
        }),
      ]);
    const applications = list.filter((r) => r.type === 'application.created');
    const [members, links] = await Promise.all([
      tx.membership.findMany({
        where: { id: { in: ids(applications, 'applicationId') } },
        select: { id: true, userId: true },
      }),
      tx.contractorLink.findMany({
        where: { id: { in: ids(applications, 'applicationId') } },
        select: { id: true, contractorOrgId: true, requestedById: true },
      }),
    ]);
    const changeItems = await tx.orderChangeItem.findMany({
      where: {
        request: {
          orderId: {
            in: ids(
              list.filter(
                (r) => r.type.startsWith('order.change_a') || r.type === 'order.change_rejected',
              ),
              'orderId',
            ),
          },
        },
        decidedById: { not: null },
      },
      select: {
        productName: true,
        toQuantity: true,
        decidedById: true,
        decidedAt: true,
        request: { select: { orderId: true } },
      },
      orderBy: { decidedAt: 'desc' },
    });

    // Who acted, per notice, before names are looked up.
    const actor = new Map<string, string | null>();
    const facts = new Map<
      string,
      Omit<NoticeDetails, 'by'> & { contractorId: string | null; providerId: string | null }
    >();
    for (const r of list) {
      const q = p(r);
      const order = orders.find((o) => o.id === q.orderId);
      const delivery = deliveries.find((d) => d.id === q.deliveryId);
      const payment = payments.find((x) => x.id === q.paymentId);
      let by = str(q.byId) ?? (r.type === 'task.completed' ? str(q.by) : null);
      let item: string | null = null;
      let contractorId =
        order?.contractorOrgId ??
        delivery?.contractorOrgId ??
        payment?.contractorOrgId ??
        str(q.contractorId);
      if (!by) {
        if (r.type === 'order.placed') by = order?.placedById ?? null;
        else if (r.type === 'order.change_requested' || r.type === 'order.edited')
          by = orderRequests.find((x) => x.id === q.requestId)?.requestedById ?? null;
        else if (r.type === 'delivery.change_requested')
          by = deliveryRequests.find((x) => x.id === q.requestId)?.requestedById ?? null;
        else if (r.type === 'delivery.change_approved' || r.type === 'delivery.change_rejected')
          by =
            deliveryRequests.filter((x) => x.deliveryId === q.deliveryId && x.decidedById).at(-1)
              ?.decidedById ?? null;
        else if (r.type === 'payment.submitted' || r.type === 'payment.logged')
          by = payment?.submittedById ?? null;
        else if (r.type.startsWith('payment.')) by = payment?.reviewedById ?? null;
        else if (r.type === 'ingredient.ordered')
          by = ingredientOrders.find((x) => x.id === q.ingredientOrderId)?.requestedById ?? null;
        else if (r.type === 'ingredient.fulfilled')
          by = ingredientOrders.find((x) => x.id === q.ingredientOrderId)?.fulfilledById ?? null;
        else if (r.type === 'order.change_accepted' || r.type === 'order.change_rejected')
          by =
            changeItems.find(
              (x) => x.request.orderId === q.orderId && (!q.product || x.productName === q.product),
            )?.decidedById ?? null;
      }
      if (r.type === 'application.created') {
        const m = members.find((x) => x.id === q.applicationId);
        const l = links.find((x) => x.id === q.applicationId);
        by = m?.userId ?? l?.requestedById ?? null;
        contractorId = l?.contractorOrgId ?? null;
        item = str(q.name);
      }
      if (r.type.startsWith('order.change_') && q.product)
        item =
          q.quantity !== undefined && q.quantity !== null && q.product
            ? `${String(q.product)} ${String(q.quantity)}`
            : String(q.product);
      if (r.type.startsWith('ingredient.'))
        item =
          str(q.ingredient) ??
          str(q.name) ??
          ingredientOrders.find((x) => x.id === q.ingredientOrderId)?.ingredient.name ??
          null;
      if (r.type.startsWith('task.')) item = str(q.title);
      actor.set(r.id, by);
      facts.set(r.id, {
        contractor: null,
        provider: null,
        contractorId,
        providerId:
          order?.organizationId ?? delivery?.organizationId ?? payment?.organizationId ?? null,
        deliveryDate: isoDay(order?.deliveryDate ?? delivery?.deliveryDate) ?? str(q.deliveryDate),
        item,
      });
    }
    const people = await orgPeople(
      tx,
      orgId,
      [...actor.values()].filter((x): x is string => Boolean(x)),
    );
    const orgIds = [...facts.values()]
      .flatMap((f) => [f.contractorId, f.providerId])
      .filter((x): x is string => Boolean(x));
    const orgs = new Map(
      (
        await tx.organization.findMany({
          where: { id: { in: [...new Set(orgIds)] } },
          select: { id: true, name: true },
        })
      ).map((o) => [o.id, o.name]),
    );
    for (const r of list) {
      const f = facts.get(r.id)!;
      const who = actor.get(r.id);
      out.set(r.id, {
        by: who ? (people.get(who)?.name ?? null) : null,
        contractor: f.contractorId ? (orgs.get(f.contractorId) ?? null) : null,
        provider: f.providerId ? (orgs.get(f.providerId) ?? null) : null,
        deliveryDate: f.deliveryDate,
        item: f.item,
      });
    }
  }
  return out;
}
