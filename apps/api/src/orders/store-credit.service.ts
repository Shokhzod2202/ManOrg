import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { addDays, localDate } from '../common/time';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { FinanceService } from '../finance/finance.service';
import { unitPriceAt } from '../finance/pricing';
import { priceForTier, tierForBuyer } from '../market/tier-pricing';
import { CREDIT_DAYS, suggestCredit } from './credit-suggestion';

/** What an order is worth at the store's prices now (tier price or sale, else the anchor price). */
export async function orderValueNow(
  tx: Tx,
  providerId: string,
  buyerId: string,
  lines: { productId: string; quantity: number }[],
): Promise<number> {
  const tier = await tierForBuyer(tx, providerId, buyerId);
  const at = new Date();
  let total = 0;
  for (const l of lines) {
    const anchor = await unitPriceAt(tx, l.productId, at);
    total += ((await priceForTier(tx, tier, l.productId, anchor, at)) ?? 0) * l.quantity;
  }
  return total;
}

export interface CreditInput {
  limit: number | null;
  block: boolean;
}

/** Deliveries that are in the balance. */
const DELIVERED = ['completed', 'confirmed', 'change_requested'] as const;
/** Orders this far back that were never delivered count as open, as on the store's page. */
const OPEN_DAYS_BACK = 21;

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-credit-limits.md): how much a store may owe its
 * distributor. Used credit is what the store owes now (deliveries minus approved payments, the
 * official balance) plus its orders not delivered yet, at today's prices. The limit never changes
 * a balance; it only decides whether a new order is taken at once.
 */
@Injectable()
export class StoreCreditService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly finance: FinanceService,
  ) {}

  /** Owed now, and the worth of the store's orders that are not delivered yet. */
  async used(tx: Tx, sellerId: string, buyerId: string) {
    const owed = await this.finance.owed(tx, sellerId, buyerId);
    const pair = { organizationId: sellerId, contractorOrgId: buyerId };
    const since = new Date(Date.now() - OPEN_DAYS_BACK * 86_400_000);
    const orders = await tx.order.findMany({
      where: { ...pair, status: 'placed', deliveryDate: { gte: since } },
      select: { deliveryDate: true, lines: { select: { productId: true, quantity: true } } },
    });
    // A delivery that was completed is in the balance already.
    const done = await tx.delivery.findMany({
      where: {
        ...pair,
        status: { in: [...DELIVERED] },
        deliveryDate: { in: orders.map((o) => o.deliveryDate) },
      },
      select: { deliveryDate: true },
    });
    const delivered = new Set(done.map((d) => d.deliveryDate.getTime()));
    const sum = new Map<string, number>();
    for (const o of orders)
      if (!delivered.has(o.deliveryDate.getTime()))
        for (const l of o.lines) sum.set(l.productId, (sum.get(l.productId) ?? 0) + l.quantity);
    const lines = [...sum].map(([productId, quantity]) => ({ productId, quantity }));
    return { owed, onOrder: await orderValueNow(tx, sellerId, buyerId, lines) };
  }

  /** How many won past the limit the store would be with `more` added; 0 within it. */
  async over(tx: Tx, sellerId: string, buyerId: string, limit: number, more: number) {
    const { owed, onOrder } = await this.used(tx, sellerId, buyerId);
    return Math.max(0, owed + onOrder + more - limit);
  }

  private async state(
    tx: Tx,
    sellerId: string,
    buyerId: string,
    link: { creditLimit: number | null; creditBlock: boolean },
  ) {
    const u = await this.used(tx, sellerId, buyerId);
    return {
      limit: link.creditLimit,
      block: link.creditBlock,
      ...u,
      left: link.creditLimit === null ? null : link.creditLimit - u.owed - u.onOrder,
    };
  }

  private async customer(tx: Tx, org: OrgContext, linkId: string) {
    if (org.organizationType !== 'distributor') throw Errors.forbidden();
    const link = await tx.contractorLink.findFirst({
      where: { id: linkId, organizationId: org.organizationId, status: 'approved' },
      select: { id: true, contractorOrgId: true, creditLimit: true, creditBlock: true },
    });
    if (!link) throw Errors.notFound('Customer');
    return link;
  }

  forCustomer(user: AuthUser, org: OrgContext, linkId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.customer(tx, org, linkId);
      return this.state(tx, org.organizationId, link.contractorOrgId, link);
    });
  }

  setForCustomer(user: AuthUser, org: OrgContext, linkId: string, input: CreditInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.customer(tx, org, linkId);
      const after = await tx.contractorLink.update({
        where: { id: linkId },
        data: {
          creditLimit: input.limit,
          creditBlock: input.limit !== null && input.block,
          version: { increment: 1 },
        },
        select: { creditLimit: true, creditBlock: true },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'contractor_link.credit',
        entity: 'contractor_link',
        entityId: linkId,
        before: { creditLimit: link.creditLimit, creditBlock: link.creditBlock },
        after,
      });
      return this.state(tx, org.organizationId, link.contractorOrgId, after);
    });
  }

  /** A limit worth considering, from how this store paid. The store never sees it. */
  suggestion(user: AuthUser, org: OrgContext, linkId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await this.customer(tx, org, linkId);
      const pair = { organizationId: org.organizationId, contractorOrgId: link.contractorOrgId };
      const seller = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { timezone: true },
      });
      const from = new Date(`${addDays(localDate(seller.timezone), -CREDIT_DAYS)}T00:00:00Z`);
      const deliveries = await tx.delivery.findMany({
        where: { ...pair, status: { in: [...DELIVERED] }, deliveryDate: { gte: from } },
        select: { deliveryDate: true, totalValue: true },
      });
      const payments = await tx.payment.findMany({
        where: { ...pair, status: 'approved', paymentDate: { gte: from } },
        select: { paymentDate: true, approvedAmount: true },
      });
      const sum = (all: { amount: number }[]) => all.reduce((s, x) => s + x.amount, 0);
      const history = {
        deliveries: deliveries.flatMap((d) =>
          d.totalValue
            ? [{ day: d.deliveryDate.toISOString().slice(0, 10), amount: d.totalValue }]
            : [],
        ),
        payments: payments.flatMap((p) =>
          p.approvedAmount && p.paymentDate
            ? [{ day: p.paymentDate.toISOString().slice(0, 10), amount: p.approvedAmount }]
            : [],
        ),
      };
      const owed = await this.finance.owed(tx, org.organizationId, link.contractorOrgId);
      const opening = owed - sum(history.deliveries) + sum(history.payments);
      return suggestCredit({ opening, ...history });
    });
  }

  /** The store's own side: the limit a supplier gave it, and what is left of it. */
  forSupplier(user: AuthUser, org: OrgContext, supplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      if (org.organizationType !== 'contractor') throw Errors.forbidden();
      const link = await tx.contractorLink.findFirst({
        where: {
          organizationId: supplierId,
          contractorOrgId: org.organizationId,
          status: 'approved',
        },
        select: { creditLimit: true, creditBlock: true },
      });
      if (!link) throw Errors.notFound('Supplier');
      await switchOrganization(tx, supplierId);
      return this.state(tx, supplierId, org.organizationId, link);
    });
  }
}
