import { sellUnitProblem } from '../market/sell-unit';
import { countPromotedOrder } from '../market/promotions.service';
import { isSeller } from '../common/org-types';
import { dayProblem, localNow } from '../market/order-terms';
import { priceForTier, tierForBuyer } from '../market/tier-pricing';
import { byProductOrder, productOrder, RUNS_STORE } from '../common/memberships';
import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { localDate, timeToHhmm } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import { orderValueNow, StoreCreditService } from './store-credit.service';
import { defaultDeliveryDate, diffLines } from './order-dates';
import {
  type ChangeRequestInput,
  type ListOrdersInput,
  type PlaceOrderInput,
  type SetLinesInput,
} from './orders.schemas';

const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
/** Deliveries in these states close ordering for that day (decided 2026-11-13). */
const DONE_STATES = ['completed', 'confirmed', 'change_requested'] as const;

@Injectable()
export class OrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
    private readonly credit: StoreCreditService,
  ) {}

  // ------------------------------------------------------------ contractor side

  /** Providers that approved the calling contractor (ACC-6). */
  providers(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const links = await tx.contractorLink.findMany({
        where: { contractorOrgId: org.organizationId, status: 'approved' },
        include: { bakery: { select: { id: true, name: true, type: true } } },
        orderBy: { createdAt: 'asc' },
      });
      return { items: links.map((l) => l.bakery), nextCursor: null };
    });
  }

  /** ORD-1: the provider's available products. Unapproved contractors see nothing (ACC-6). */
  catalog(user: AuthUser, org: OrgContext, providerId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.enterProvider(tx, org, providerId);
      const products = await tx.product.findMany({
        where: { organizationId: providerId, available: true, deletedAt: null },
        // Decided 2026-11-30: the bakery's custom order; the screen can also sort A to Z or by type.
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          name: true,
          imageUrl: true,
          sortOrder: true,
          type: { select: { id: true, name: true } },
          prices: {
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
            take: 1,
            select: { unitPrice: true },
          },
        },
      });
      return {
        items: await Promise.all(
          products.map(async (p) => ({
            id: p.id,
            name: p.name,
            imageUrl: await this.storage.signedUrl(p.imageUrl),
            type: p.type,
            sortOrder: p.sortOrder,
            // F-001: the price the contractor will pay per unit delivered.
            unitPrice: p.prices[0]?.unitPrice ?? null,
          })),
        ),
        nextCursor: null,
      };
    });
  }

  defaultDate(user: AuthUser, org: OrgContext, providerId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const provider = await this.enterProvider(tx, org, providerId);
      return { ...defaultDeliveryDate(provider.timezone), timezone: provider.timezone };
    });
  }

  /** ORD-2: one active order per contractor, provider and delivery date. */
  place(user: AuthUser, org: OrgContext, input: PlaceOrderInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const provider = await this.enterProvider(tx, org, input.providerId);
      const today = localDate(provider.timezone);
      if (input.deliveryDate < today) {
        throw Errors.validation({ deliveryDate: ['Choose today or a later day.'] });
      }
      if (input.deliveryDate === today)
        await this.assertTodayOpen(tx, provider.id, org.organizationId, today);
      const existing = await tx.order.findFirst({
        where: {
          organizationId: provider.id,
          contractorOrgId: org.organizationId,
          deliveryDate: dateOf(input.deliveryDate),
          status: 'placed',
        },
        select: { id: true },
      });
      if (existing) {
        throw Errors.conflict(
          'ORDER_EXISTS',
          'You already have an order for this day; send a change request instead.',
        );
      }
      const products = await this.availableProducts(
        tx,
        provider.id,
        input.lines.map((l) => l.productId),
      );
      await this.assertDistributorTerms(
        tx,
        provider,
        org.organizationId,
        input.deliveryDate,
        input.lines,
      );
      await this.assertSellUnits(tx, provider.id, input.lines);
      // Decided 2026-12-30: past the store's credit limit the order is not taken, or waits for the
      // seller, as the seller chose.
      const creditOver =
        provider.type === 'distributor' && provider.link.creditLimit !== null
          ? await this.credit.over(
              tx,
              provider.id,
              org.organizationId,
              provider.link.creditLimit,
              await this.orderValue(tx, provider.id, org.organizationId, input.lines),
            )
          : 0;
      if (creditOver && provider.link.creditBlock)
        throw Errors.conflict(
          'CREDIT_LIMIT',
          'This order goes over the credit limit this supplier gave you. Pay something first, or order less.',
        );
      const order = await tx.order.create({
        data: {
          organizationId: provider.id,
          contractorOrgId: org.organizationId,
          deliveryDate: dateOf(input.deliveryDate),
          placedById: user.userId,
          creditOver: creditOver || null,
          // organization_id and contractor_org_id come from the order through the composite key.
          lines: {
            create: input.lines.map((l) => ({
              productId: l.productId,
              productName: products.get(l.productId)!,
              quantity: l.quantity,
            })),
          },
        },
      });
      await this.audit.record(tx, {
        organizationId: provider.id,
        actor: actorFor(user),
        action: 'order.place',
        entity: 'order',
        entityId: order.id,
        after: {
          deliveryDate: input.deliveryDate,
          lines: input.lines,
          ...(creditOver ? { creditOver } : {}),
        },
      });
      // PRM-6: lines from a promotion the store sees count as ordered from it.
      await countPromotedOrder(tx, provider.id, org.organizationId, input.lines);
      await this.notifyProvider(tx, provider.id, 'order.placed', {
        orderId: order.id,
        deliveryDate: input.deliveryDate,
      });
      if (!creditOver)
        await this.autoConfirm(tx, user, provider, org.organizationId, order.id, input.lines);
      return this.present(tx, order.id);
    });
  }

  /**
   * ORD-3 (decided 2026-11-13): a contractor's edit never changes the order. It becomes a change
   * request with one item per product, which people at the provider accept or reject.
   */
  requestChange(user: AuthUser, org: OrgContext, orderId: string, input: ChangeRequestInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, contractorOrgId: org.organizationId },
        include: { lines: true },
      });
      if (!order) throw Errors.notFound('Order');
      if (order.status !== 'placed')
        throw Errors.conflict('ORDER_CANCELLED', 'This order is cancelled.');
      await switchOrganization(tx, order.organizationId);
      const delivery = await tx.delivery.findFirst({
        where: {
          organizationId: order.organizationId,
          contractorOrgId: org.organizationId,
          deliveryDate: order.deliveryDate,
          status: { in: [...DONE_STATES] },
        },
        select: { id: true },
      });
      if (delivery)
        throw Errors.conflict(
          'DELIVERY_DONE',
          'This delivery is completed; ask for a delivery change instead.',
        );
      const items = diffLines(order.lines, input.lines);
      if (items.length === 0) throw Errors.validation({ lines: ['Nothing changes.'] });
      // Decided 2026-12-08 (owner): a product sold by the box is asked for in whole boxes.
      await this.assertSellUnits(
        tx,
        order.organizationId,
        items.map((i) => ({ productId: i.productId, quantity: i.to })),
      );
      const names = await this.availableProducts(
        tx,
        order.organizationId,
        items.filter((i) => i.kind === 'add' || i.kind === 'increase').map((i) => i.productId),
      );
      for (const l of order.lines) names.set(l.productId, l.productName);
      const request = await tx.orderChangeRequest.create({
        data: {
          organizationId: order.organizationId,
          contractorOrgId: org.organizationId,
          orderId: order.id,
          requestedById: user.userId,
          note: input.note ?? null,
          items: {
            create: items.map((i) => ({
              productId: i.productId,
              productName: names.get(i.productId) ?? '',
              fromQuantity: i.from,
              toQuantity: i.to,
              kind: i.kind,
            })),
          },
        },
      });
      await this.audit.record(tx, {
        organizationId: order.organizationId,
        actor: actorFor(user),
        action: 'order.change_request',
        entity: 'order',
        entityId: order.id,
        after: { requestId: request.id, items },
      });
      // Decided 2026-11-29: with "accept automatically" on, the change is applied at once.
      const provider = await tx.organization.findUniqueOrThrow({
        where: { id: order.organizationId },
        select: { orderChangesAutoAccept: true },
      });
      // Decided 2026-12-30: a change that takes the store past its credit limit waits for a person.
      if (provider.orderChangesAutoAccept && !(await this.changeOverCredit(tx, order, input))) {
        const wanted = input.lines.filter((l) => l.quantity > 0);
        await this.replaceLines(tx, order, wanted, names);
        await tx.order.update({
          where: { id: order.id },
          data: {
            version: { increment: 1 },
            status: wanted.length === 0 ? 'cancelled' : 'placed',
          },
        });
        await tx.orderChangeItem.updateMany({
          where: { requestId: request.id },
          data: { status: 'accepted', autoAccepted: true, decidedAt: new Date() },
        });
        await tx.orderChangeRequest.update({
          where: { id: request.id },
          data: { status: 'closed' },
        });
        await this.audit.record(tx, {
          organizationId: order.organizationId,
          actor: actorFor(user),
          action: 'order.change_auto_accept',
          entity: 'order',
          entityId: order.id,
          before: {
            lines: order.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
          },
          after: { requestId: request.id, lines: wanted },
        });
        await this.notifyProvider(tx, order.organizationId, 'order.edited', {
          orderId: order.id,
          requestId: request.id,
        });
        await this.notifications.notify(tx, {
          organizationId: order.organizationId,
          userIds: await this.contractorAdmins(tx, order.contractorOrgId),
          audienceOrgId: order.contractorOrgId,
          type: 'order.change_accepted',
          payload: { orderId: order.id, product: '', quantity: 0 },
        });
      } else {
        await this.notifyProvider(tx, order.organizationId, 'order.change_requested', {
          orderId: order.id,
          requestId: request.id,
        });
      }
      return this.presentRequest(tx, request.id);
    });
  }

  // ------------------------------------------------------------ provider side and shared reads

  /** Orders for a date range: the provider sees all contractors; a contractor sees its own. */
  list(user: AuthUser, org: OrgContext, input: ListOrdersInput) {
    const contractorSide = org.organizationType === 'contractor';
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.order.findMany({
        where: {
          ...(contractorSide
            ? { contractorOrgId: org.organizationId }
            : {
                organizationId: org.organizationId,
                ...(input.contractor_id ? { contractorOrgId: input.contractor_id } : {}),
              }),
          deliveryDate: { gte: dateOf(input.from), lte: dateOf(input.to) },
        },
        orderBy: [{ deliveryDate: 'asc' }, { placedAt: 'asc' }],
        select: { id: true },
      });
      // One at a time: presenting an order looks into the provider's products briefly.
      const items = [];
      for (const r of rows) items.push(await this.present(tx, r.id));
      const money = !contractorSide && orgCan(org, 'finance.view');
      if (!money) return { items, nextCursor: null };
      const over = await this.creditOvers(
        tx,
        items.map((o) => o.id),
      );
      return {
        items: (await this.withValues(tx, org.organizationId, items)).map((o) => ({
          ...o,
          creditOver: over.get(o.id) ?? null,
        })),
        nextCursor: null,
      };
    });
  }

  get(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const order = await tx.order.findFirst({
        where: {
          id,
          OR: [{ organizationId: org.organizationId }, { contractorOrgId: org.organizationId }],
        },
        select: { id: true },
      });
      if (!order) throw Errors.notFound('Order');
      const shown = await this.present(tx, id);
      const money = isSeller(org.organizationType) && orgCan(org, 'finance.view');
      return money
        ? { ...shown, creditOver: (await this.creditOvers(tx, [id])).get(id) ?? null }
        : shown;
    });
  }

  /** Decided 2026-12-30: how far over the store's credit limit each order was when placed. */
  private async creditOvers(tx: Tx, ids: string[]): Promise<Map<string, number | null>> {
    const rows = await tx.order.findMany({
      where: { id: { in: ids }, creditOver: { not: null } },
      select: { id: true, creditOver: true },
    });
    return new Map(rows.map((r) => [r.id, r.creditOver]));
  }

  /**
   * Decided 2026-11-30: what each order is worth. Until its delivery is completed it is an
   * estimate (ordered quantity at today's price); after, the real amount the delivery recorded
   * (delivered quantity at the price copied when it was completed, F-001 FIN-2 and FIN-5).
   */
  private async withValues<O extends Awaited<ReturnType<OrdersService['present']>>>(
    tx: Tx,
    providerId: string,
    orders: O[],
  ) {
    if (!orders.length) return orders.map((o) => ({ ...o, value: null }));
    const now = new Date();
    const productIds = [...new Set(orders.flatMap((o) => o.lines.map((l) => l.productId)))];
    const [prices, deliveries] = await Promise.all([
      tx.productPrice.findMany({
        where: {
          organizationId: providerId,
          productId: { in: productIds },
          effectiveFrom: { lte: now },
        },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        select: { productId: true, unitPrice: true },
      }),
      tx.delivery.findMany({
        where: {
          organizationId: providerId,
          status: { in: [...DONE_STATES] },
          totalValue: { not: null },
          OR: orders.map((o) => ({
            contractorOrgId: o.contractor.id,
            deliveryDate: dateOf(o.deliveryDate),
          })),
        },
        include: { lines: { orderBy: { productName: 'asc' } } },
      }),
    ]);
    const current = new Map<string, number>();
    for (const p of prices) if (!current.has(p.productId)) current.set(p.productId, p.unitPrice);
    // Store platform M1: each buyer's estimate uses its price tier at this seller.
    const tiered = new Map<string, number | null>();
    for (const o of orders) {
      // Every buyer, tier or not: a sale lowers the price for everyone (decided 2026-12-08).
      const tier = await tierForBuyer(tx, providerId, o.contractor.id);
      for (const l of o.lines) {
        const key = `${o.contractor.id}:${l.productId}`;
        if (!tiered.has(key))
          tiered.set(
            key,
            await priceForTier(tx, tier, l.productId, current.get(l.productId) ?? null, now),
          );
      }
    }
    return orders.map((o) => {
      const d = deliveries.find(
        (x) => x.contractorOrgId === o.contractor.id && isoOf(x.deliveryDate) === o.deliveryDate,
      );
      if (d && o.status === 'placed') {
        const ordered = new Set(o.lines.map((l) => l.productId));
        const byProduct = new Map(d.lines.map((l) => [l.productId, l]));
        const lines = [
          ...o.lines.map((l) => {
            const dl = byProduct.get(l.productId);
            return {
              productId: l.productId,
              productName: l.productName,
              quantity: dl?.deliveredQuantity ?? 0,
              unitPrice: dl?.unitPrice ?? null,
              amount: dl?.lineValue ?? 0,
            };
          }),
          ...d.lines
            .filter((l) => !ordered.has(l.productId) && l.deliveredQuantity > 0)
            .map((l) => ({
              productId: l.productId,
              productName: l.productName,
              quantity: l.deliveredQuantity,
              unitPrice: l.unitPrice,
              amount: l.lineValue ?? 0,
            })),
        ];
        return {
          ...o,
          value: { kind: 'actual' as const, amount: d.totalValue ?? 0, unpriced: 0, lines },
        };
      }
      const lines = o.lines.map((l) => {
        const key = `${o.contractor.id}:${l.productId}`;
        const unitPrice = tiered.has(key)
          ? (tiered.get(key) ?? null)
          : (current.get(l.productId) ?? null);
        return {
          productId: l.productId,
          productName: l.productName,
          quantity: l.quantity,
          unitPrice,
          amount: unitPrice === null ? null : unitPrice * l.quantity,
        };
      });
      return {
        ...o,
        value:
          o.status === 'cancelled'
            ? null
            : {
                kind: 'estimate' as const,
                amount: lines.reduce((n, l) => n + (l.amount ?? 0), 0),
                unpriced: lines.filter((l) => l.unitPrice === null).length,
                lines,
              },
      };
    });
  }

  /** ORD-4: totals per product for one delivery date, which feed that day's production plan. */
  totals(user: AuthUser, org: OrgContext, date: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const lines = await tx.orderLine.findMany({
        where: {
          organizationId: org.organizationId,
          order: { deliveryDate: dateOf(date), status: 'placed' },
        },
        select: { productId: true, productName: true, quantity: true },
      });
      const totals = new Map<string, { productId: string; name: string; quantity: number }>();
      for (const l of lines) {
        const t = totals.get(l.productId) ?? {
          productId: l.productId,
          name: l.productName,
          quantity: 0,
        };
        t.quantity += l.quantity;
        totals.set(l.productId, t);
      }
      // Decided 2026-11-30: in the bakery's custom product order.
      const rank = await productOrder(tx, org.organizationId, [...totals.keys()]);
      return {
        deliveryDate: date,
        items: byProductOrder(
          [...totals.values()].map((x) => ({ ...x, productName: x.name })),
          rank,
        ).map(({ productName: _n, ...x }) => x),
      };
    });
  }

  /** The provider admin corrects an order directly; audited (orders.edit). */
  setLines(user: AuthUser, org: OrgContext, id: string, version: number, input: SetLinesInput) {
    if (!isSeller(org.organizationType))
      throw Errors.forbidden('Stores change orders through change requests.');
    return this.db.run(dbContext(user, org), async (tx) => {
      const order = await tx.order.findFirst({
        where: { id, organizationId: org.organizationId },
        include: { lines: true },
      });
      if (!order) throw Errors.notFound('Order');
      if (order.version !== version) throw Errors.versionConflict();
      const names = await this.availableProducts(
        tx,
        org.organizationId,
        input.lines.map((l) => l.productId),
        true,
      );
      for (const l of order.lines) names.set(l.productId, l.productName);
      await this.replaceLines(tx, order, input.lines, names);
      const result = await tx.order.updateMany({
        where: { id, version },
        data: {
          version: { increment: 1 },
          status: input.lines.length === 0 ? 'cancelled' : 'placed',
        },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'order.edit',
        entity: 'order',
        entityId: id,
        before: {
          lines: order.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        },
        after: { lines: input.lines },
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: await this.contractorAdmins(tx, order.contractorOrgId),
        audienceOrgId: order.contractorOrgId,
        type: 'order.edited',
        payload: { orderId: id, byId: user.userId },
      });
      return this.present(tx, id);
    });
  }

  /** Open change requests: everyone at the provider who sees orders; a contractor sees its own. */
  listChangeRequests(user: AuthUser, org: OrgContext, status: 'open' | 'closed', dates?: string[]) {
    const contractorSide = org.organizationType === 'contractor';
    if (!contractorSide && !orgCan(org, 'orders.readDueNext')) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.orderChangeRequest.findMany({
        where: {
          status,
          ...(contractorSide
            ? { contractorOrgId: org.organizationId }
            : { organizationId: org.organizationId }),
          // Decided 2026-12-04: the Orders page shows the history of the day it shows.
          ...(dates?.length
            ? { order: { deliveryDate: { in: dates.map((d) => new Date(`${d}T00:00:00Z`)) } } }
            : {}),
        },
        // Decided 2026-11-29: closed ones are the change history, newest first.
        orderBy: { createdAt: status === 'closed' ? 'desc' : 'asc' },
        ...(status === 'closed' ? { take: dates?.length ? 500 : 100 } : {}),
        select: { id: true },
      });
      return {
        // One at a time: each looks into the bakery's product order.
        items: await (async () => {
          const out = [];
          for (const r of rows) out.push(await this.presentRequest(tx, r.id));
          return out;
        })(),
        nextCursor: null,
      };
    });
  }

  /**
   * Accept or reject one product change (decided 2026-11-13). Additions and increases: any
   * employee or admin. Decreases and removals: the admin only. Accepting applies it to the order.
   */
  decideItem(user: AuthUser, org: OrgContext, itemId: string, accept: boolean) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const item = await tx.orderChangeItem.findFirst({
        where: { id: itemId, organizationId: org.organizationId },
        include: { request: true },
      });
      if (!item) throw Errors.notFound('Change');
      const growing = item.kind === 'add' || item.kind === 'increase';
      const allowed = growing ? orgCan(org, 'orders.acceptAdditions') : orgCan(org, 'orders.edit');
      if (!allowed)
        throw Errors.forbidden(
          'Only an admin can accept or reject a smaller quantity or a removed product.',
        );
      const decided = await tx.orderChangeItem.updateMany({
        where: { id: itemId, status: 'pending' },
        data: {
          status: accept ? 'accepted' : 'rejected',
          decidedById: user.userId,
          decidedAt: new Date(),
        },
      });
      if (decided.count !== 1)
        throw Errors.conflict('NOT_PENDING', 'This change has already been decided.');
      const order = await tx.order.findUniqueOrThrow({
        where: { id: item.request.orderId },
        include: { lines: true },
      });
      if (accept) {
        const lines = order.lines
          .filter((l) => l.productId !== item.productId)
          .map((l) => ({ productId: l.productId, quantity: l.quantity }));
        if (item.toQuantity > 0)
          lines.push({ productId: item.productId, quantity: item.toQuantity });
        const names = new Map(order.lines.map((l) => [l.productId, l.productName]));
        names.set(item.productId, item.productName);
        await this.replaceLines(tx, order, lines, names);
        await tx.order.update({
          where: { id: order.id },
          data: { version: { increment: 1 }, status: lines.length === 0 ? 'cancelled' : 'placed' },
        });
      }
      const pending = await tx.orderChangeItem.count({
        where: { requestId: item.requestId, status: 'pending' },
      });
      if (pending === 0)
        await tx.orderChangeRequest.update({
          where: { id: item.requestId },
          data: { status: 'closed' },
        });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: accept ? 'order.change_accept' : 'order.change_reject',
        entity: 'order',
        entityId: order.id,
        before: { productId: item.productId, quantity: item.fromQuantity },
        after: {
          productId: item.productId,
          quantity: accept ? item.toQuantity : item.fromQuantity,
          kind: item.kind,
        },
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: await this.contractorAdmins(tx, order.contractorOrgId),
        audienceOrgId: order.contractorOrgId,
        type: accept ? 'order.change_accepted' : 'order.change_rejected',
        payload: { orderId: order.id, product: item.productName, quantity: item.toQuantity },
      });
      return this.presentRequest(tx, item.requestId);
    });
  }

  /**
   * Decided 2026-11-29: a rejected change can still be accepted later by an admin (from the
   * change history), until the delivery is recorded. It is applied as if accepted then, audited,
   * and the contractor is told.
   */
  acceptRejected(user: AuthUser, org: OrgContext, itemId: string) {
    if (!isSeller(org.organizationType) || !orgCan(org, 'orders.edit')) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const item = await tx.orderChangeItem.findFirst({
        where: { id: itemId, organizationId: org.organizationId },
        include: { request: true },
      });
      if (!item) throw Errors.notFound('Change');
      const order = await tx.order.findUniqueOrThrow({
        where: { id: item.request.orderId },
        include: { lines: true },
      });
      const delivered = await tx.delivery.findFirst({
        where: {
          organizationId: order.organizationId,
          contractorOrgId: order.contractorOrgId,
          deliveryDate: order.deliveryDate,
          status: { in: [...DONE_STATES] },
        },
        select: { id: true },
      });
      if (delivered)
        throw Errors.conflict(
          'DELIVERY_DONE',
          'This delivery is already recorded; ask for a delivery correction instead.',
        );
      const changed = await tx.orderChangeItem.updateMany({
        where: { id: itemId, status: 'rejected' },
        data: { status: 'accepted', decidedById: user.userId, decidedAt: new Date() },
      });
      if (changed.count !== 1)
        throw Errors.conflict('NOT_REJECTED', 'Only a rejected change can be accepted later.');
      const lines = order.lines
        .filter((l) => l.productId !== item.productId)
        .map((l) => ({ productId: l.productId, quantity: l.quantity }));
      if (item.toQuantity > 0) lines.push({ productId: item.productId, quantity: item.toQuantity });
      const names = new Map(order.lines.map((l) => [l.productId, l.productName]));
      names.set(item.productId, item.productName);
      await this.replaceLines(tx, order, lines, names);
      await tx.order.update({
        where: { id: order.id },
        data: { version: { increment: 1 }, status: lines.length === 0 ? 'cancelled' : 'placed' },
      });
      const current = order.lines.find((l) => l.productId === item.productId)?.quantity ?? 0;
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'order.change_reject_undone',
        entity: 'order',
        entityId: order.id,
        before: { productId: item.productId, quantity: current, rejectedAt: item.decidedAt },
        after: { productId: item.productId, quantity: item.toQuantity, itemId },
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: await this.contractorAdmins(tx, order.contractorOrgId),
        audienceOrgId: order.contractorOrgId,
        type: 'order.change_accepted',
        payload: { orderId: order.id, product: item.productName, quantity: item.toQuantity },
      });
      return this.presentRequest(tx, item.requestId);
    });
  }

  // ------------------------------------------------------------ helpers

  /**
   * Moves a contractor's transaction into the provider's organization after checking the provider
   * approved this contractor. Only catalogue and own-order rows are read there.
   */
  private async enterProvider(tx: Tx, org: OrgContext, providerId: string) {
    if (org.organizationType !== 'contractor') throw Errors.forbidden();
    const link = await tx.contractorLink.findFirst({
      where: {
        organizationId: providerId,
        contractorOrgId: org.organizationId,
        status: 'approved',
      },
      select: {
        id: true,
        deliveryWeekdays: true,
        cutoffDaysBefore: true,
        cutoffTime: true,
        minOrderValue: true,
        autoConfirm: true,
        autoConfirmMax: true,
        creditLimit: true,
        creditBlock: true,
      },
    });
    if (!link) throw Errors.notFound('Provider');
    await switchOrganization(tx, providerId);
    const provider = await tx.organization.findUniqueOrThrow({
      where: { id: providerId },
      select: { id: true, timezone: true, type: true, orderCutoffTime: true },
    });
    return { ...provider, link };
  }

  /**
   * Decided 2026-12-06 (store plan): a distributor's store orders follow the delivery days,
   * cut-off and minimum order it set for that store. Bakery orders keep their own rules.
   */
  private async assertDistributorTerms(
    tx: Tx,
    provider: Awaited<ReturnType<OrdersService['enterProvider']>>,
    buyerId: string,
    deliveryDate: string,
    lines: { productId: string; quantity: number }[],
  ) {
    if (provider.type !== 'distributor') return;
    const terms = {
      deliveryWeekdays: provider.link.deliveryWeekdays,
      cutoffDaysBefore: provider.link.cutoffDaysBefore,
      cutoffTime: provider.link.cutoffTime ?? provider.orderCutoffTime,
    };
    const { today, now } = localNow(provider.timezone);
    const problem = dayProblem(terms, deliveryDate, today, now);
    if (problem) throw Errors.validation({ deliveryDate: [problem] });
    const min = provider.link.minOrderValue;
    if (!min) return;
    const total = await this.orderValue(tx, provider.id, buyerId, lines);
    if (total < min)
      throw Errors.validation({
        lines: [
          `The smallest order is ₩${min.toLocaleString('ko-KR')}; this one is ₩${total.toLocaleString('ko-KR')}.`,
        ],
      });
  }

  /** The order's value at the store's prices now (tier price, else the anchor price). */
  private orderValue(
    tx: Tx,
    providerId: string,
    buyerId: string,
    lines: { productId: string; quantity: number }[],
  ): Promise<number> {
    return orderValueNow(tx, providerId, buyerId, lines);
  }

  /** Whether a store's change adds to the order and takes it past its credit limit. */
  private async changeOverCredit(
    tx: Tx,
    order: {
      organizationId: string;
      contractorOrgId: string;
      lines: { productId: string; quantity: number }[];
    },
    input: ChangeRequestInput,
  ): Promise<boolean> {
    const { organizationId: seller, contractorOrgId: buyer } = order;
    const link = await tx.contractorLink.findFirst({
      where: { organizationId: seller, contractorOrgId: buyer, status: 'approved' },
      select: { creditLimit: true },
    });
    if (link?.creditLimit == null) return false;
    const wanted = input.lines.filter((l) => l.quantity > 0);
    const more =
      (await this.orderValue(tx, seller, buyer, wanted)) -
      (await this.orderValue(tx, seller, buyer, order.lines));
    return more > 0 && (await this.credit.over(tx, seller, buyer, link.creditLimit, more)) > 0;
  }

  /**
   * Decided 2026-12-10 (owner): a distributor confirms a trusted store's order at once when the
   * store is switched to auto-confirm and the order is within its limit (no limit: any value).
   * Audited as its own step, so the log shows nobody checked it; the store is told as usual.
   */
  private async autoConfirm(
    tx: Tx,
    user: AuthUser,
    provider: Awaited<ReturnType<OrdersService['enterProvider']>>,
    buyerId: string,
    orderId: string,
    lines: { productId: string; quantity: number }[],
  ) {
    if (provider.type !== 'distributor' || !provider.link.autoConfirm) return;
    const value = await this.orderValue(tx, provider.id, buyerId, lines);
    const max = provider.link.autoConfirmMax;
    if (max !== null && value > max) return;
    const at = new Date();
    await tx.order.update({
      where: { id: orderId },
      data: { confirmedAt: at, version: { increment: 1 } },
    });
    await this.audit.record(tx, {
      organizationId: provider.id,
      actor: actorFor(user),
      action: 'order.auto_confirm',
      entity: 'order',
      entityId: orderId,
      before: { confirmedAt: null },
      after: { confirmedAt: at, reason: 'auto_confirm', value, max },
    });
    await this.notifications.notify(tx, {
      organizationId: provider.id,
      userIds: await this.contractorAdmins(tx, buyerId),
      audienceOrgId: buyerId,
      type: 'order.confirmed',
      payload: { orderId, auto: true },
    });
  }

  /**
   * Decided 2026-12-06 (store plan): the distributor confirms a store's order after checking
   * stock. A note tells the store why quantities changed. Audited; the store's admins are told.
   */
  confirm(user: AuthUser, org: OrgContext, orderId: string, note: string | undefined) {
    if (!isSeller(org.organizationType) || !orgCan(org, 'orders.edit')) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, organizationId: org.organizationId },
      });
      if (!order) throw Errors.notFound('Order');
      if (order.status !== 'placed')
        throw Errors.conflict('ORDER_CANCELLED', 'This order is cancelled.');
      const at = new Date();
      await tx.order.update({
        where: { id: orderId },
        data: {
          confirmedAt: at,
          confirmedById: user.userId,
          sellerNote: note ?? null,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'order.confirm',
        entity: 'order',
        entityId: orderId,
        before: { confirmedAt: order.confirmedAt, sellerNote: order.sellerNote },
        after: { confirmedAt: at, sellerNote: note ?? null },
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: await this.contractorAdmins(tx, order.contractorOrgId),
        audienceOrgId: order.contractorOrgId,
        type: 'order.confirmed',
        payload: { orderId, byId: user.userId },
      });
      return this.present(tx, orderId);
    });
  }

  private async assertTodayOpen(tx: Tx, providerId: string, contractorId: string, today: string) {
    const done = await tx.delivery.findFirst({
      where: {
        organizationId: providerId,
        contractorOrgId: contractorId,
        deliveryDate: dateOf(today),
        status: { in: [...DONE_STATES] },
      },
      select: { id: true },
    });
    if (done)
      throw Errors.conflict(
        'DELIVERY_DONE',
        "Today's delivery is already completed; order for another day.",
      );
  }

  /**
   * Decided 2026-12-08 (owner): a product the wholesaler sells by the box only is ordered in
   * whole boxes. Only the store's own orders and change requests are checked; the seller may
   * still confirm or deliver less than a box when short.
   */
  private async assertSellUnits(
    tx: Tx,
    providerId: string,
    lines: { productId: string; quantity: number }[],
  ) {
    if (!lines.length) return;
    const rows = await tx.product.findMany({
      where: { id: { in: lines.map((l) => l.productId) }, organizationId: providerId },
      select: { id: true, name: true, caseQuantity: true, sellUnit: true },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const problems = lines
      .map((l) => {
        const p = byId.get(l.productId);
        return p ? sellUnitProblem(p, l.quantity) : null;
      })
      .filter((m): m is string => m !== null);
    if (problems.length) throw Errors.validation({ lines: problems });
  }

  /** Product names by id; refuses products that are not the provider's or not available. */
  private async availableProducts(
    tx: Tx,
    providerId: string,
    ids: string[],
    includeUnavailable = false,
  ) {
    const unique = [...new Set(ids)];
    const rows = await tx.product.findMany({
      where: {
        id: { in: unique },
        organizationId: providerId,
        deletedAt: null,
        ...(includeUnavailable ? {} : { available: true }),
      },
      select: { id: true, name: true },
    });
    if (rows.length !== unique.length) {
      const ok = new Set(rows.map((r) => r.id));
      throw Errors.validation({
        lines: unique.filter((id) => !ok.has(id)).map((id) => `${id} is not available to order.`),
      });
    }
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private async replaceLines(
    tx: Tx,
    order: { id: string; organizationId: string; contractorOrgId: string },
    lines: { productId: string; quantity: number }[],
    names: Map<string, string>,
  ) {
    // Products already ticked as made stay made, up to the new quantity.
    const before = await tx.orderLine.findMany({ where: { orderId: order.id } });
    const made = new Map(before.map((l) => [l.productId, l]));
    await tx.orderLine.deleteMany({ where: { orderId: order.id } });
    if (lines.length > 0) {
      await tx.orderLine.createMany({
        data: lines.map((l) => ({
          organizationId: order.organizationId,
          contractorOrgId: order.contractorOrgId,
          orderId: order.id,
          productId: l.productId,
          productName: names.get(l.productId) ?? '',
          quantity: l.quantity,
          madeQuantity: Math.min(made.get(l.productId)?.madeQuantity ?? 0, l.quantity),
          madeById: made.get(l.productId)?.madeById ?? null,
          madeAt: made.get(l.productId)?.madeAt ?? null,
        })),
      });
    }
  }

  /** New orders and change requests go to everyone at the provider (decided 2026-11-13). */
  private async notifyProvider(
    tx: Tx,
    providerId: string,
    type: string,
    payload: Record<string, string>,
  ) {
    const members = await tx.membership.findMany({
      where: { organizationId: providerId, status: 'active' },
      select: { userId: true },
    });
    await this.notifications.notify(tx, {
      organizationId: providerId,
      userIds: members.map((m) => m.userId),
      type,
      payload,
    });
  }

  /**
   * The contractor's admins. Their memberships belong to the contractor organization, so the
   * transaction looks there briefly and returns to the provider.
   */
  private async contractorAdmins(tx: Tx, contractorOrgId: string): Promise<string[]> {
    const current = await tx.$queryRaw<
      { org: string }[]
    >`SELECT current_setting('app.organization_id', true) AS org`;
    await switchOrganization(tx, contractorOrgId);
    const admins = await tx.membership.findMany({
      where: { organizationId: contractorOrgId, status: 'active', ...RUNS_STORE },
      select: { userId: true },
    });
    await switchOrganization(tx, current[0]?.org ?? '');
    return admins.map((a) => a.userId);
  }

  async present(tx: Tx, id: string) {
    const o = await tx.order.findUniqueOrThrow({
      where: { id },
      include: {
        lines: { orderBy: { productName: 'asc' } },
        bakery: { select: { id: true, name: true } },
        contractor: { select: { id: true, name: true } },
        changeRequests: { where: { status: 'open' }, select: { id: true } },
      },
    });
    // DTM-4: both sides see the standing approximate delivery time on the order.
    const link = await tx.contractorLink.findFirst({
      where: { organizationId: o.organizationId, contractorOrgId: o.contractorOrgId },
      select: { approxStart: true, approxEnd: true },
    });
    // Decided 2026-11-30: lines in the bakery's custom product order, on both sides.
    const rank = await productOrder(
      tx,
      o.organizationId,
      o.lines.map((l) => l.productId),
    );
    o.lines = byProductOrder(o.lines, rank);
    const delivery = await tx.delivery.findFirst({
      where: {
        organizationId: o.organizationId,
        contractorOrgId: o.contractorOrgId,
        deliveryDate: o.deliveryDate,
      },
      select: { id: true, status: true },
    });
    // Only the seller's own people see who drives and loads (RLS hides them from the store).
    const staffIds = [o.driverId, o.loaderId].filter((x): x is string => !!x);
    const staff = staffIds.length
      ? await tx.membership.findMany({
          where: { organizationId: o.organizationId, userId: { in: staffIds } },
          select: { userId: true, displayName: true, user: { select: { name: true } } },
        })
      : [];
    const people = new Map(
      staff.map((m) => [m.userId, { id: m.userId, name: m.displayName || m.user.name }]),
    );
    return {
      id: o.id,
      provider: o.bakery,
      contractor: o.contractor,
      deliveryDate: isoOf(o.deliveryDate),
      status: o.status,
      placedAt: o.placedAt,
      lines: o.lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        quantity: l.quantity,
      })),
      openChangeRequestIds: o.changeRequests.map((r) => r.id),
      // Decided 2026-12-06: the seller checked the order; its note says why quantities changed.
      confirmedAt: o.confirmedAt,
      sellerNote: o.sellerNote,
      approxTime:
        link?.approxStart && link.approxEnd
          ? { start: timeToHhmm(link.approxStart), end: timeToHhmm(link.approxEnd) }
          : null,
      // Decided 2026-12-10 (owner): processing on the order's own page.
      processingAt: o.processingAt,
      expectedTime: o.expectedTime,
      driver: people.get(o.driverId ?? '') ?? null,
      loader: people.get(o.loaderId ?? '') ?? null,
      delivery: delivery ? { id: delivery.id, status: delivery.status } : null,
      version: o.version,
    };
  }

  private async presentRequest(tx: Tx, id: string) {
    const r = await tx.orderChangeRequest.findUniqueOrThrow({
      where: { id },
      include: {
        items: { orderBy: { productName: 'asc' } },
        order: { select: { deliveryDate: true, contractor: { select: { id: true, name: true } } } },
      },
    });
    // Decided 2026-11-30: in the bakery's custom product order.
    r.items = byProductOrder(
      r.items,
      await productOrder(
        tx,
        r.organizationId,
        r.items.map((i) => i.productId),
      ),
    );
    // Decided 2026-11-29: who asked and who decided each change, for the change history.
    const people = await tx.user.findMany({
      where: {
        id: {
          in: [r.requestedById, ...r.items.flatMap((i) => (i.decidedById ? [i.decidedById] : []))],
        },
      },
      select: { id: true, name: true },
    });
    const person = (id: string | null) =>
      id ? { id, name: people.find((p) => p.id === id)?.name ?? '' } : null;
    return {
      id: r.id,
      orderId: r.orderId,
      contractor: r.order.contractor,
      deliveryDate: isoOf(r.order.deliveryDate),
      note: r.note,
      status: r.status,
      requestedBy: person(r.requestedById),
      items: r.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        productName: i.productName,
        fromQuantity: i.fromQuantity,
        toQuantity: i.toQuantity,
        kind: i.kind,
        status: i.status,
        needsAdmin: i.kind === 'decrease' || i.kind === 'remove',
        decidedAt: i.decidedAt,
        decidedBy: person(i.decidedById),
        autoAccepted: i.autoAccepted,
      })),
      createdAt: r.createdAt,
    };
  }
}
