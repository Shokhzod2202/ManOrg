import { isSeller } from '../common/org-types';
import { byProductOrder, productOrder, RUNS_STORE } from '../common/memberships';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { hhmmToTime, localDate, timeToHhmm, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { inClosedPeriod, priceDelivery } from '../finance/pricing';
import { shipDelivery } from '../market/stock-ledger';
import { autoReceiveDelivery } from '../market/auto-receive';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentRequestsService } from '../finance/payment-requests.service';
import { queueDeliveryPosts } from '../telegram/group-posts';
import {
  type ApproxTimeInput,
  type DeliveryChangeInput,
  type ListDeliveriesInput,
  type SaveDeliveryInput,
} from './deliveries.schemas';

const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);

interface LineInput {
  productId: string;
  deliveredQuantity: number;
}

/**
 * How much money a person sees on a delivery: everything, only prices and values (a store's
 * manager, decided 2026-12-26: not what was paid or is owed), or none.
 */
type Money = 'all' | 'prices' | 'none';
const moneyFor = (org: OrgContext): Money =>
  orgCan(org, 'finance.view') ? 'all' : orgCan(org, 'invoices.read') ? 'prices' : 'none';

@Injectable()
export class DeliveriesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly paymentRequests: PaymentRequestsService,
  ) {}

  // ------------------------------------------------------------ contractors and DTM

  /** DEL-2: the provider's approved contractors with their standing delivery time. */
  contractors(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const links = await tx.contractorLink.findMany({
        where: { organizationId: org.organizationId, status: 'approved' },
        include: { contractor: { select: { id: true, name: true } } },
      });
      const items = links
        .map((l) => ({
          contractor: l.contractor,
          approxTime: approx(l),
          storeApproval: l.storeApproval,
        }))
        .sort((a, b) =>
          (a.approxTime?.start ?? '99:99').localeCompare(b.approxTime?.start ?? '99:99'),
        );
      return { items, nextCursor: null };
    });
  }

  /**
   * DTM-1 to DTM-3, DTM-6: one standing time per contractor, every day, until changed. A change
   * applies to deliveries from the next day on and to today's if not yet completed. Audited;
   * the contractor's admins and the provider's people are notified.
   */
  setApproxTime(user: AuthUser, org: OrgContext, contractorId: string, input: ApproxTimeInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.link(tx, org, contractorId);
      const { timezone } = await this.provider(tx, org.organizationId);
      await tx.contractorLink.update({
        where: { id: link.id },
        data: {
          approxStart: hhmmToTime(input.start),
          approxEnd: hhmmToTime(input.end),
          version: { increment: 1 },
        },
      });
      const open = await tx.delivery.findMany({
        where: {
          organizationId: org.organizationId,
          contractorOrgId: contractorId,
          deliveryDate: { gte: dateOf(localDate(timezone)) },
          status: 'draft',
        },
      });
      for (const d of open) {
        const date = isoOf(d.deliveryDate);
        await tx.delivery.update({
          where: { id: d.id },
          data: {
            windowStart: zonedToUtc(date, input.start, timezone),
            windowEnd: zonedToUtc(date, input.end, timezone),
          },
        });
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'contractor_link.approx_time_set',
        entity: 'contractor_link',
        entityId: link.id,
        before: { approxTime: approx(link) },
        after: { approxTime: input, draftDeliveriesUpdated: open.length },
      });
      const people = await tx.membership.findMany({
        where: { organizationId: org.organizationId, status: 'active' },
        select: { userId: true },
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: [
          ...people.map((p) => p.userId),
          ...(await this.contractorAdmins(tx, contractorId, org.organizationId)),
        ],
        type: 'delivery.approx_time_changed',
        // The store's rules for its admins; the seller's own people are not members there.
        audienceOrgId: contractorId,
        payload: { contractorId, start: input.start, end: input.end, byId: user.userId },
      });
      return { contractor: { id: contractorId }, approxTime: input };
    });
  }

  /**
   * Decided 2026-12-07 (owner): the seller chooses, per store, whether the store approves each
   * delivery (DEL-5). Off: a completed delivery is confirmed at once. Deliveries already waiting
   * keep waiting for the store's Approve. Audited.
   */
  setStoreApproval(user: AuthUser, org: OrgContext, contractorId: string, on: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.link(tx, org, contractorId);
      if (link.storeApproval !== on) {
        await tx.contractorLink.update({
          where: { id: link.id },
          data: { storeApproval: on, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'contractor_link.store_approval_set',
          entity: 'contractor_link',
          entityId: link.id,
          before: { storeApproval: link.storeApproval },
          after: { storeApproval: on },
        });
      }
      return { contractor: { id: contractorId }, storeApproval: on };
    });
  }

  // ------------------------------------------------------------ delivery management (DEL-1 to DEL-4)

  /** DEL-2: the delivery for a contractor and day, or a draft preview built from that day's order. */
  getForDay(user: AuthUser, org: OrgContext, contractorId: string, date: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.link(tx, org, contractorId);
      const existing = await this.find(tx, org.organizationId, contractorId, date);
      if (existing) return this.present(tx, existing.id, moneyFor(org));
      const order = await this.order(tx, org.organizationId, contractorId, date);
      const { timezone } = await this.provider(tx, org.organizationId);
      const time = approx(link);
      return {
        id: null,
        provider: { id: org.organizationId },
        contractor: { id: contractorId },
        deliveryDate: date,
        window: time
          ? {
              start: zonedToUtc(date, time.start, timezone),
              end: zonedToUtc(date, time.end, timezone),
              startTime: time.start,
              endTime: time.end,
            }
          : null,
        status: 'not_started',
        lines: byProductOrder(
          order?.lines ?? [],
          await productOrder(
            tx,
            org.organizationId,
            (order?.lines ?? []).map((l) => l.productId),
          ),
        ).map((l) => ({
          productId: l.productId,
          productName: l.productName,
          orderedQuantity: l.quantity,
          deliveredQuantity: l.quantity,
          difference: 0,
          isUnordered: false,
        })),
        pendingChange: null,
        completedAt: null,
        confirmedAt: null,
        version: 0,
      };
    });
  }

  /** DEL-1, DEL-3, DEL-4: one delivery per contractor per day; edits only while it is a draft. */
  save(
    user: AuthUser,
    org: OrgContext,
    contractorId: string,
    date: string,
    input: SaveDeliveryInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.link(tx, org, contractorId);
      const { timezone } = await this.provider(tx, org.organizationId);
      let delivery = await this.find(tx, org.organizationId, contractorId, date);
      if (delivery && delivery.status !== 'draft') {
        throw Errors.conflict(
          'DELIVERY_LOCKED',
          'This delivery is completed; it changes only through an approved change request.',
        );
      }
      const order = await this.order(tx, org.organizationId, contractorId, date);
      const before = delivery
        ? await tx.deliveryLine.findMany({ where: { deliveryId: delivery.id } })
        : [];
      if (!delivery) {
        const time = approx(link);
        delivery = await tx.delivery.create({
          data: {
            organizationId: org.organizationId,
            contractorOrgId: contractorId,
            orderId: order?.id ?? null,
            deliveryDate: dateOf(date),
            windowStart: time ? zonedToUtc(date, time.start, timezone) : null,
            windowEnd: time ? zonedToUtc(date, time.end, timezone) : null,
          },
        });
      }
      const current = new Map(before.map((l) => [l.productId, l.deliveredQuantity]));
      await this.writeLines(tx, delivery, order?.lines ?? [], input.lines, current);
      await tx.delivery.update({ where: { id: delivery.id }, data: { version: { increment: 1 } } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'delivery.save',
        entity: 'delivery',
        entityId: delivery.id,
        before: {
          lines: before.map((l) => ({ productId: l.productId, delivered: l.deliveredQuantity })),
        },
        after: { lines: input.lines },
      });
      return this.present(tx, delivery.id);
    });
  }

  complete(user: AuthUser, org: OrgContext, id: string) {
    return this.transition(
      user,
      org,
      id,
      'draft',
      'completed',
      'delivery.complete',
      async (tx, d) => {
        // F-001: the value is fixed now, from the delivered numbers and today's prices.
        const total = await priceDelivery(tx, d.id, new Date(), false);
        // Store platform M3: a distributor's delivered goods leave its stock.
        if (org.organizationType === 'distributor')
          await shipDelivery(tx, org.organizationId, d.id, user.userId);
        // A delivery completed after its settlement period closed counts in the open period.
        if (
          total !== 0 &&
          (await inClosedPeriod(tx, org.organizationId, d.contractorOrgId, d.deliveryDate))
        ) {
          await tx.balanceAdjustment.create({
            data: {
              organizationId: org.organizationId,
              contractorOrgId: d.contractorOrgId,
              deliveryId: d.id,
              effectiveDate: new Date(`${await this.todayFor(tx, org.organizationId)}T00:00:00Z`),
              amount: total,
              reason: `Delivery of ${isoOf(d.deliveryDate)} completed after its settlement period was closed`,
              createdById: user.userId,
            },
          });
        }
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: await this.contractorAdmins(tx, d.contractorOrgId, org.organizationId),
          audienceOrgId: d.contractorOrgId,
          type: 'delivery.completed',
          payload: { deliveryId: d.id, deliveryDate: isoOf(d.deliveryDate), byId: user.userId },
        });
        // Decided 2026-12-03: connected Telegram groups get the numbers.
        await queueDeliveryPosts(tx, 'delivery.completed', await this.present(tx, d.id, 'none'));
        // Decided 2026-12-07: a store that does not approve deliveries gets it confirmed at once.
        await this.autoConfirm(tx, user, org, d);
      },
    );
  }

  /**
   * Confirms a just-completed delivery when its store does not approve deliveries (the seller's
   * switch, off by default). Audited as its own step, so the log shows it was not the store.
   */
  private async autoConfirm(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    d: { id: string; contractorOrgId: string },
  ) {
    const link = await tx.contractorLink.findFirst({
      where: {
        organizationId: org.organizationId,
        contractorOrgId: d.contractorOrgId,
        status: 'approved',
      },
      select: { storeApproval: true },
    });
    if (!link || link.storeApproval) return;
    const now = new Date();
    const done = await tx.delivery.updateMany({
      where: { id: d.id, status: 'completed' },
      data: { status: 'confirmed', confirmedAt: now, version: { increment: 1 } },
    });
    if (done.count !== 1) return;
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'delivery.auto_confirm',
      entity: 'delivery',
      entityId: d.id,
      before: { status: 'completed' },
      after: { status: 'confirmed', at: now, reason: 'store_approval_off' },
    });
    await this.stockIn(tx, user, d.id, org.organizationId);
    // Decided 2026-12-10 (owner): a distributor may ask for payment once a delivery is confirmed.
    await this.paymentRequests.afterDelivery(tx, d.id);
  }

  /**
   * Auto Stock In (decided 2026-12-11, owner): a confirmed delivery goes into the store's stock if
   * it turned the switch on; decided 2026-12-12, an approved correction moves that stock to the
   * corrected quantities.
   */
  private stockIn(
    tx: Tx,
    user: AuthUser,
    deliveryId: string,
    backTo: string,
    correction?: { requestId: string },
  ) {
    return autoReceiveDelivery(
      tx,
      { audit: this.audit, notifications: this.notifications },
      deliveryId,
      actorFor(user),
      backTo,
      correction,
    );
  }

  /** DEL-5: the contractor admin approves a completed delivery. */
  confirm(user: AuthUser, org: OrgContext, id: string) {
    return this.transition(
      user,
      org,
      id,
      'completed',
      'confirmed',
      'delivery.confirm',
      async (tx, d) => {
        await queueDeliveryPosts(tx, 'delivery.confirmed', await this.present(tx, d.id, 'none'));
        // The transaction is in the seller's organization here (for its audit entry).
        await this.stockIn(tx, user, d.id, d.organizationId);
        await this.paymentRequests.afterDelivery(tx, d.id);
      },
    );
  }

  /**
   * DEL-6, decided 2026-11-28: once a delivery is recorded (completed or confirmed), either side
   * asks to correct some products; the delivery stays as it is until the other side decides.
   * One request at a time.
   */
  requestChange(user: AuthUser, org: OrgContext, id: string, input: DeliveryChangeInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await tx.delivery.findFirst({
        where: {
          id,
          OR: [{ organizationId: org.organizationId }, { contractorOrgId: org.organizationId }],
        },
      });
      if (!d) throw Errors.notFound('Delivery');
      const side: Side = d.organizationId === org.organizationId ? 'provider' : 'contractor';
      if (d.status === 'change_requested') {
        throw Errors.conflict(
          'CHANGE_PENDING',
          'A change is already waiting for an answer on this delivery.',
        );
      }
      if (d.status !== 'completed' && d.status !== 'confirmed') {
        throw Errors.conflict(
          'NOT_RECORDED',
          'Only a completed delivery can be corrected; a draft is simply edited.',
        );
      }
      if (side === 'contractor') await switchOrganization(tx, d.organizationId);
      // Decided 2026-11-29: either side may add products that were not on the delivery; they
      // must be the provider's. Names are kept with the request so the other side reads them.
      const current = await tx.deliveryLine.findMany({
        where: { deliveryId: d.id },
        select: { productId: true, productName: true },
      });
      const known = new Map(current.map((l) => [l.productId, l.productName]));
      const added = input.lines.filter((l) => !known.has(l.productId)).map((l) => l.productId);
      if (added.length) {
        const found = await tx.product.findMany({
          where: { id: { in: added }, organizationId: d.organizationId, deletedAt: null },
          select: { id: true, name: true },
        });
        if (found.length !== new Set(added).size) {
          throw Errors.validation({
            lines: ['Every product must be one of this provider’s products.'],
          });
        }
        for (const p of found) known.set(p.id, p.name);
      }
      const lines = input.lines.map((l) => ({
        ...l,
        productName: known.get(l.productId) ?? '',
        ...(current.some((c) => c.productId === l.productId) ? {} : { added: true }),
      }));
      const request = await tx.deliveryChangeRequest.create({
        data: {
          organizationId: d.organizationId,
          contractorOrgId: d.contractorOrgId,
          deliveryId: d.id,
          requestedById: user.userId,
          payload: { lines, side, fromStatus: d.status },
          reason: input.reason,
        },
      });
      await tx.delivery.update({
        where: { id: d.id },
        data: { status: 'change_requested', version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: d.organizationId,
        actor: actorFor(user),
        action: 'delivery.change_request',
        entity: 'delivery',
        entityId: d.id,
        after: { requestId: request.id, side, lines, reason: input.reason },
      });
      // The other side is told.
      await this.notifications.notify(tx, {
        organizationId: d.organizationId,
        userIds:
          side === 'contractor'
            ? await this.notifications.admins(tx, d.organizationId)
            : await this.contractorAdmins(tx, d.contractorOrgId, d.organizationId),
        ...(side === 'contractor' ? {} : { audienceOrgId: d.contractorOrgId }),
        type: 'delivery.change_requested',
        payload: { deliveryId: d.id, requestId: request.id },
      });
      await queueDeliveryPosts(
        tx,
        'delivery.change_requested',
        await this.present(tx, d.id, 'none'),
      );
      return this.present(tx, d.id, moneyFor(org));
    });
  }

  /**
   * Decided 2026-11-29: the provider's products, for adding one that was not on the delivery to a
   * correction. Either side of the delivery may read them; names only, no prices.
   */
  products(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await tx.delivery.findFirst({
        where: {
          id,
          OR: [{ organizationId: org.organizationId }, { contractorOrgId: org.organizationId }],
        },
        select: { organizationId: true },
      });
      if (!d) throw Errors.notFound('Delivery');
      if (d.organizationId !== org.organizationId) await switchOrganization(tx, d.organizationId);
      const rows = await tx.product.findMany({
        where: { organizationId: d.organizationId, deletedAt: null },
        select: { id: true, name: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      return { items: rows };
    });
  }

  /**
   * DEL-6, decided 2026-11-28: the other side approves (the delivery changes and counts as
   * confirmed) or rejects (it goes back to how it was).
   */
  decideChange(user: AuthUser, org: OrgContext, id: string, requestId: string, approve: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await tx.delivery.findFirst({
        where: {
          id,
          OR: [{ organizationId: org.organizationId }, { contractorOrgId: org.organizationId }],
        },
      });
      if (!d) throw Errors.notFound('Delivery');
      const mySide: Side = d.organizationId === org.organizationId ? 'provider' : 'contractor';
      const request = await tx.deliveryChangeRequest.findFirst({
        where: { id: requestId, deliveryId: id },
      });
      if (!request) throw Errors.notFound('Change request');
      const asked = storedPayload.parse(request.payload);
      const askedBy: Side = asked.side ?? 'contractor';
      if (askedBy === mySide) {
        throw Errors.forbidden('The other side decides on this change.');
      }
      // Writes belong to the provider's organization, also when the contractor decides.
      if (mySide === 'contractor') await switchOrganization(tx, d.organizationId);
      const decided = await tx.deliveryChangeRequest.updateMany({
        where: { id: requestId, status: 'pending' },
        data: {
          status: approve ? 'approved' : 'rejected',
          decidedById: user.userId,
          decidedAt: new Date(),
        },
      });
      if (decided.count !== 1)
        throw Errors.conflict('NOT_PENDING', 'This request has already been decided.');
      const before = await tx.deliveryLine.findMany({ where: { deliveryId: id } });
      const lines = asked.lines.map((l) => ({
        productId: l.productId,
        deliveredQuantity: l.deliveredQuantity,
      }));
      if (approve) {
        const order = d.orderId
          ? await tx.order.findUnique({ where: { id: d.orderId }, include: { lines: true } })
          : null;
        await this.writeLines(
          tx,
          d,
          order?.lines ?? [],
          lines,
          new Map(before.map((l) => [l.productId, l.deliveredQuantity])),
        );
        // F-001: keep the prices copied at completion; a new line gets today's price. A change to
        // a delivery whose period is closed becomes an adjustment in the open period (rule 9).
        if (d.totalValue !== null) {
          const total = await priceDelivery(tx, id, new Date(), true);
          const difference = total - d.totalValue;
          if (
            difference !== 0 &&
            (await inClosedPeriod(tx, d.organizationId, d.contractorOrgId, d.deliveryDate))
          ) {
            await tx.balanceAdjustment.create({
              data: {
                organizationId: d.organizationId,
                contractorOrgId: d.contractorOrgId,
                deliveryId: id,
                effectiveDate: new Date(`${await this.todayFor(tx, d.organizationId)}T00:00:00Z`),
                amount: difference,
                reason: `Delivery of ${isoOf(d.deliveryDate)} corrected after its settlement period was closed`,
                createdById: user.userId,
              },
            });
          }
        }
      }
      // Approved: both sides agree on the numbers, so it counts as confirmed. Rejected: back to
      // how it was (still waiting for confirmation, or confirmed).
      const next = approve ? 'confirmed' : (asked.fromStatus ?? 'confirmed');
      await tx.delivery.update({
        where: { id },
        data: {
          status: next,
          ...(next === 'confirmed' && !d.confirmedAt ? { confirmedAt: new Date() } : {}),
          version: { increment: 1 },
        },
      });
      // Decided 2026-12-11 (owner): agreed numbers can go into the store's stock (once); decided
      // 2026-12-12, stock the delivery already put in moves to the corrected numbers.
      if (approve && next === 'confirmed')
        await this.stockIn(tx, user, id, d.organizationId, { requestId });
      await this.audit.record(tx, {
        organizationId: d.organizationId,
        actor: actorFor(user),
        action: approve ? 'delivery.change_approve' : 'delivery.change_reject',
        entity: 'delivery',
        entityId: id,
        before: {
          lines: before.map((l) => ({ productId: l.productId, delivered: l.deliveredQuantity })),
        },
        after: approve ? { lines, askedBy } : { unchanged: true, askedBy },
      });
      // The side that asked is told.
      await this.notifications.notify(tx, {
        organizationId: d.organizationId,
        userIds:
          askedBy === 'contractor'
            ? await this.contractorAdmins(tx, d.contractorOrgId, d.organizationId)
            : await this.notifications.admins(tx, d.organizationId),
        ...(askedBy === 'contractor' ? { audienceOrgId: d.contractorOrgId } : {}),
        type: approve ? 'delivery.change_approved' : 'delivery.change_rejected',
        payload: { deliveryId: id },
      });
      await queueDeliveryPosts(
        tx,
        approve ? 'delivery.change_approved' : 'delivery.change_rejected',
        await this.present(tx, id, 'none'),
      );
      return this.present(tx, id, moneyFor(org));
    });
  }

  /** Deliveries for a date range: the provider sees all contractors, a contractor its own. */
  list(user: AuthUser, org: OrgContext, input: ListDeliveriesInput) {
    const contractorSide = org.organizationType === 'contractor';
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.delivery.findMany({
        where: {
          ...(contractorSide
            ? { contractorOrgId: org.organizationId }
            : {
                organizationId: org.organizationId,
                ...(input.contractor_id ? { contractorOrgId: input.contractor_id } : {}),
              }),
          deliveryDate: { gte: dateOf(input.from), lte: dateOf(input.to) },
          ...(input.status ? { status: input.status } : {}),
        },
        orderBy: [{ deliveryDate: 'asc' }, { windowStart: 'asc' }],
        select: { id: true },
      });
      // One at a time: presenting a delivery looks into the provider's products briefly.
      const items = [];
      for (const r of rows) items.push(await this.present(tx, r.id, moneyFor(org)));
      return { items, nextCursor: null };
    });
  }

  get(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await tx.delivery.findFirst({
        where: {
          id,
          OR: [{ organizationId: org.organizationId }, { contractorOrgId: org.organizationId }],
        },
        select: { id: true },
      });
      if (!d) throw Errors.notFound('Delivery');
      return this.present(tx, id, moneyFor(org));
    });
  }

  // ------------------------------------------------------------ helpers

  private async transition(
    user: AuthUser,
    org: OrgContext,
    id: string,
    from: 'draft' | 'completed',
    to: 'completed' | 'confirmed',
    action: string,
    after: (
      tx: Tx,
      d: { id: string; organizationId: string; contractorOrgId: string; deliveryDate: Date },
    ) => Promise<void>,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const side =
        to === 'confirmed'
          ? { contractorOrgId: org.organizationId }
          : { organizationId: org.organizationId };
      const d = await tx.delivery.findFirst({ where: { id, ...side } });
      if (!d) throw Errors.notFound('Delivery');
      const now = new Date();
      const result = await tx.delivery.updateMany({
        where: { id, status: from },
        data: {
          status: to,
          ...(to === 'completed' ? { completedAt: now } : { confirmedAt: now }),
          version: { increment: 1 },
        },
      });
      if (result.count !== 1)
        throw Errors.conflict('WRONG_STATUS', `Only a ${from} delivery can become ${to}.`);
      // The audit entry belongs to the provider's organization, also when the contractor confirms.
      if (d.organizationId !== org.organizationId) await switchOrganization(tx, d.organizationId);
      await this.audit.record(tx, {
        organizationId: d.organizationId,
        actor: actorFor(user),
        action,
        entity: 'delivery',
        entityId: id,
        before: { status: from },
        after: { status: to, at: now },
      });
      await after(tx, d);
      return this.present(tx, id);
    });
  }

  /** Ordered and delivered numbers stay separate; the difference is derived, never typed. */
  private async writeLines(
    tx: Tx,
    delivery: { id: string; organizationId: string; contractorOrgId: string },
    ordered: { productId: string; productName: string; quantity: number }[],
    given: LineInput[],
    current: Map<string, number>,
  ) {
    const orderedMap = new Map(ordered.map((l) => [l.productId, l]));
    const givenMap = new Map(given.map((l) => [l.productId, l.deliveredQuantity]));
    const extra = given.filter((l) => !orderedMap.has(l.productId)).map((l) => l.productId);
    const keptExtra = [...current.keys()].filter((p) => !orderedMap.has(p) && !givenMap.has(p));
    const products = await tx.product.findMany({
      where: {
        id: { in: [...extra, ...keptExtra] },
        organizationId: delivery.organizationId,
        deletedAt: null,
      },
      select: { id: true, name: true },
    });
    if (products.filter((p) => extra.includes(p.id)).length !== new Set(extra).size) {
      throw Errors.validation({
        lines: ['Every product must be one of this provider’s products.'],
      });
    }
    const names = new Map(products.map((p) => [p.id, p.name]));
    const rows = [
      ...ordered.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        orderedQuantity: l.quantity,
        deliveredQuantity: givenMap.get(l.productId) ?? current.get(l.productId) ?? l.quantity,
        isUnordered: false,
      })),
      ...[...new Set([...extra, ...keptExtra])].map((productId) => ({
        productId,
        productName: names.get(productId) ?? '',
        orderedQuantity: 0,
        deliveredQuantity: givenMap.get(productId) ?? current.get(productId) ?? 0,
        isUnordered: true,
      })),
    ];
    await tx.deliveryLine.deleteMany({ where: { deliveryId: delivery.id } });
    if (rows.length > 0) {
      await tx.deliveryLine.createMany({
        data: rows.map((r) => ({
          ...r,
          organizationId: delivery.organizationId,
          contractorOrgId: delivery.contractorOrgId,
          deliveryId: delivery.id,
        })),
      });
    }
  }

  private async link(tx: Tx, org: OrgContext, contractorId: string) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
    const link = await tx.contractorLink.findFirst({
      where: {
        organizationId: org.organizationId,
        contractorOrgId: contractorId,
        status: 'approved',
      },
    });
    if (!link) throw Errors.notFound('Store');
    return link;
  }

  private provider(tx: Tx, id: string) {
    return tx.organization.findUniqueOrThrow({ where: { id }, select: { timezone: true } });
  }

  private find(tx: Tx, providerId: string, contractorId: string, date: string) {
    return tx.delivery.findFirst({
      where: {
        organizationId: providerId,
        contractorOrgId: contractorId,
        deliveryDate: dateOf(date),
      },
    });
  }

  private order(tx: Tx, providerId: string, contractorId: string, date: string) {
    return tx.order.findFirst({
      where: {
        organizationId: providerId,
        contractorOrgId: contractorId,
        deliveryDate: dateOf(date),
        status: 'placed',
      },
      include: { lines: { orderBy: { productName: 'asc' } } },
    });
  }

  /** The contractor's admins: read in the contractor's organization, then back to the provider. */
  private async contractorAdmins(
    tx: Tx,
    contractorOrgId: string,
    providerId: string,
  ): Promise<string[]> {
    await switchOrganization(tx, contractorOrgId);
    const admins = await tx.membership.findMany({
      where: { organizationId: contractorOrgId, status: 'active', ...RUNS_STORE },
      select: { userId: true },
    });
    await switchOrganization(tx, providerId);
    return admins.map((a) => a.userId);
  }

  /** F-001 FIN-4, PAY-8: value, paid so far from approved payments, and what remains. */
  private async money(tx: Tx, deliveryId: string, totalValue: number | null) {
    const paid = await tx.paymentAllocation.aggregate({
      where: { deliveryId, payment: { status: 'approved' } },
      _sum: { amount: true },
    });
    const paidValue = paid._sum.amount ?? 0;
    return {
      totalValue,
      paidValue,
      remainingValue: totalValue === null ? null : totalValue - paidValue,
    };
  }

  private async todayFor(tx: Tx, organizationId: string): Promise<string> {
    const { timezone } = await this.provider(tx, organizationId).catch(() => ({
      timezone: 'Asia/Seoul',
    }));
    return localDate(timezone);
  }

  async present(tx: Tx, id: string, money: Money = 'all') {
    const d = await tx.delivery.findUniqueOrThrow({
      where: { id },
      include: {
        lines: { orderBy: [{ isUnordered: 'asc' }, { productName: 'asc' }] },
        bakery: { select: { id: true, name: true } },
        contractor: { select: { id: true, name: true } },
        changeRequests: {
          where: { status: 'pending' },
          select: { id: true, payload: true, reason: true, createdAt: true },
        },
      },
    });
    const { timezone } = await this.provider(tx, d.organizationId).catch(() => ({
      timezone: 'Asia/Seoul',
    }));
    const local = (t: Date | null) =>
      t
        ? new Intl.DateTimeFormat('en-GB', {
            timeZone: timezone,
            hourCycle: 'h23',
            hour: '2-digit',
            minute: '2-digit',
          }).format(t)
        : null;
    const pending = d.changeRequests[0];
    // Decided 2026-11-30: the bakery's custom product order on both sides; products added that
    // were not ordered stay after the ordered ones.
    const rank = await productOrder(
      tx,
      d.organizationId,
      d.lines.map((l) => l.productId),
    );
    const lines = [
      ...byProductOrder(
        d.lines.filter((l) => !l.isUnordered),
        rank,
      ),
      ...byProductOrder(
        d.lines.filter((l) => l.isUnordered),
        rank,
      ),
    ];
    return {
      id: d.id,
      provider: d.bakery,
      contractor: d.contractor,
      deliveryDate: isoOf(d.deliveryDate),
      window:
        d.windowStart && d.windowEnd
          ? {
              start: d.windowStart,
              end: d.windowEnd,
              startTime: local(d.windowStart),
              endTime: local(d.windowEnd),
            }
          : null,
      status: d.status,
      lines: lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        orderedQuantity: l.orderedQuantity,
        deliveredQuantity: l.deliveredQuantity,
        difference: l.deliveredQuantity - l.orderedQuantity,
        isUnordered: l.isUnordered,
        ...(money !== 'none' ? { unitPrice: l.unitPrice, lineValue: l.lineValue } : {}),
      })),
      ...(money === 'all' ? await this.money(tx, d.id, d.totalValue) : {}),
      ...(money === 'prices' ? { totalValue: d.totalValue } : {}),
      pendingChange: pending
        ? {
            id: pending.id,
            lines: payloadLines(pending.payload),
            requestedBy: storedPayload.parse(pending.payload).side ?? 'contractor',
            reason: pending.reason,
            createdAt: pending.createdAt,
          }
        : null,
      completedAt: d.completedAt,
      confirmedAt: d.confirmedAt,
      version: d.version,
    };
  }
}

const storedPayload = z.object({
  lines: z.array(
    z.object({
      productId: z.string(),
      deliveredQuantity: z.number(),
      /** Decided 2026-11-29: kept with the request (older requests have none). */
      productName: z.string().optional(),
      /** Not on the delivery when asked. */
      added: z.boolean().optional(),
    }),
  ),
  /** Decided 2026-11-28: who asked (older requests were always the contractor's). */
  side: z.enum(['provider', 'contractor']).optional(),
  /** The delivery's status when asked, restored if the change is rejected. */
  fromStatus: z.enum(['completed', 'confirmed']).optional(),
});
type Side = 'provider' | 'contractor';

/** The lines asked for, as stored in delivery_change_requests.payload. */
function payloadLines(payload: unknown) {
  return storedPayload.parse(payload).lines.map((l) => ({
    productId: l.productId,
    deliveredQuantity: l.deliveredQuantity,
    ...(l.productName ? { productName: l.productName } : {}),
    added: l.added ?? false,
  }));
}

function approx(link: { approxStart: Date | null; approxEnd: Date | null }) {
  return link.approxStart && link.approxEnd
    ? { start: timeToHhmm(link.approxStart), end: timeToHhmm(link.approxEnd) }
    : null;
}
