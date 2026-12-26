import { Injectable } from '@nestjs/common';
import { type AuthUser } from '../common/request-context';
import { Errors } from '../common/errors';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { orgPeople, RUNS_STORE } from '../common/memberships';
import { type Prisma } from '../generated/prisma/client';
import { type Channels, NOTICE_BY_TYPE, type NoticeRules, type NoticeType } from './catalog';

const BOTH: Channels = { app: true, telegram: true };

export interface NotifyInput {
  organizationId: string;
  userIds: string[];
  type: string;
  payload: Prisma.InputJsonObject;
  /** Same key for the same user is sent once. */
  dedupeKey?: string;
  /**
   * Decided 2026-12-10: whose "who gets notifications" rules apply, when the notice is kept in
   * one organization but goes to a partner's people (a supplier's notice to a store's admins).
   * Empty: the notice's own organization.
   */
  audienceOrgId?: string;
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
    const type = NOTICE_BY_TYPE.get(input.type);
    if (!type) return this.write(tx, input, new Map(userIds.map((id) => [id, BOTH])));
    // Decided 2026-12-10 (owner): the organization's own rule says who and where. Read and
    // written inside that organization, then the caller's organization is restored.
    const [ctx] = await tx.$queryRaw<{ org: string | null; user: string | null }[]>`
      SELECT current_setting('app.organization_id', true) AS org,
             current_setting('app.user_id', true) AS user`;
    const prev = ctx?.org ?? '';
    const actor = ctx?.user || null;
    const ruleOrg = input.audienceOrgId ?? input.organizationId;
    try {
      if (prev !== ruleOrg) await switchOrganization(tx, ruleOrg);
      const routed = await this.route(tx, ruleOrg, type, userIds, actor);
      if (ruleOrg !== input.organizationId) await switchOrganization(tx, input.organizationId);
      await this.write(tx, input, routed ?? new Map(userIds.map((id) => [id, BOTH])));
    } finally {
      await switchOrganization(tx, prev);
    }
  }

  /** Who gets a notice and where, by the organization's rule; null when it has none. */
  private async route(
    tx: Tx,
    organizationId: string,
    type: NoticeType,
    userIds: string[],
    actorId: string | null,
  ): Promise<Map<string, Channels> | null> {
    const setting = await tx.notificationSetting.findUnique({ where: { organizationId } });
    const rule = (setting?.rules as unknown as NoticeRules | undefined)?.[type.type];
    if (!rule) return null;
    const members = await tx.membership.findMany({
      where: { organizationId, status: 'active', removedAt: null },
      select: { userId: true, role: true, manager: true },
    });
    const roleOf = new Map(members.map((m) => [m.userId, m.role]));
    const managers = new Set(members.filter((m) => m.manager).map((m) => m.userId));
    const out = new Map<string, Channels>();
    const add = (id: string, ch: Channels) => {
      if (!ch.app && !ch.telegram) return;
      const was = out.get(id);
      out.set(id, was ? { app: was.app || ch.app, telegram: was.telegram || ch.telegram } : ch);
    };
    for (const id of userIds) {
      const role = roleOf.get(id);
      // Not a member (a client, say): the rule is not theirs to change.
      if (!role) add(id, BOTH);
      // Decided 2026-12-26: a manager told beside the admins follows the admins' setting.
      else if (role === 'admin' || (type.audience === 'admins' && managers.has(id)))
        add(id, rule.admin);
      // Types employees may not get are only ever sent to them by the action itself.
      else add(id, type.employees ? rule.employee : BOTH);
    }
    // Added people never include the person who caused the notice.
    const extra = (id: string) => id !== actorId && !userIds.includes(id);
    if (type.audience === 'admins' && type.employees) {
      for (const m of members)
        if (m.role === 'employee' && extra(m.userId)) add(m.userId, rule.employee);
    }
    for (const id of rule.people) {
      const role = roleOf.get(id);
      // Named people always get it, unless they caused it and were not meant to.
      if (!role || (id === actorId && !userIds.includes(id))) continue;
      if (role === 'employee' && !type.employees) continue;
      add(id, BOTH);
    }
    return out;
  }

  private async write(tx: Tx, input: NotifyInput, to: Map<string, Channels>): Promise<void> {
    if (to.size === 0) return;
    const now = new Date();
    await tx.notification.createMany({
      data: [...to].map(([userId, ch]) => ({
        organizationId: input.organizationId,
        userId,
        type: input.type,
        payload: input.payload,
        dedupeKey: input.dedupeKey ?? null,
        inApp: ch.app,
        // Off in the app: never unread, never pushed to the phone.
        ...(ch.app ? {} : { readAt: now, sentAt: now }),
        ...(ch.telegram ? {} : { telegramSentAt: now }),
      })),
      skipDuplicates: true,
    });
  }

  /**
   * Decided 2026-12-26 (owner): the organization's admins and, in a store, its managers: for work a
   * manager does too (stock, tasks, chat with suppliers). Money and people notices use `admins`.
   */
  async adminsAndManagers(tx: Tx, organizationId: string): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: { organizationId, status: 'active', ...RUNS_STORE },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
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
        where: { userId: user.userId, inApp: true, ...(unreadOnly ? { readAt: null } : {}) },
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
            checkedById: true,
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
        else if (r.type === 'ingredient.arrived')
          by = ingredientOrders.find((x) => x.id === q.ingredientOrderId)?.checkedById ?? null;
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
