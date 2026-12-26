import { Injectable } from '@nestjs/common';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { type Capability } from '../permissions/permissions';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';

/** What a group is about; the app maps each to its words and the page where it is acted on. */
export type ActionKind =
  | 'deliveries.approve'
  | 'deliveries.correction'
  | 'orders.change'
  | 'payments.review'
  | 'payments.confirm'
  | 'stores.request'
  | 'staff.application'
  | 'shifts.correction'
  | 'details.change'
  | 'stock.count'
  | 'checkout.transfer'
  | 'checkout.coupon'
  | 'checkout.refund';

export interface ActionGroup {
  kind: ActionKind;
  count: number;
  /** When the oldest one came in. */
  since: string;
  /** Up to 3 partner names it is about (organizations only; never a client's name). */
  names: string[];
}

interface Found {
  at: Date;
  orgId?: string | null;
}

type Source = {
  kind: ActionKind;
  can: Capability;
  load: (tx: Tx, orgId: string) => Promise<Found[]>;
};

const SIDE = (payload: unknown) =>
  payload && typeof payload === 'object' && (payload as { side?: string }).side === 'provider'
    ? 'provider'
    : 'contractor';

/**
 * Decided 2026-12-11 (owner): "Actions needed" on Today. Everything waiting for a decision by the
 * caller in this organization, read from the records themselves (not from notices), so a group
 * goes away as soon as it is handled, by anyone. Each group is shown only to people allowed to
 * act on it (the same capabilities as the action itself). Read-only.
 */
const SOURCES: Source[] = [
  {
    // A supplier asked the store to approve a delivery (DEL-5).
    kind: 'deliveries.approve',
    can: 'deliveries.confirm',
    load: async (tx, orgId) =>
      (
        await tx.delivery.findMany({
          where: { contractorOrgId: orgId, status: 'completed' },
          select: { updatedAt: true, organizationId: true },
          take: 200,
        })
      ).map((d) => ({ at: d.updatedAt, orgId: d.organizationId })),
  },
  {
    // DEL-6: the other side asked to correct a delivery; this side decides.
    kind: 'deliveries.correction',
    can: 'deliveries.decideChange',
    load: async (tx, orgId) =>
      (
        await tx.deliveryChangeRequest.findMany({
          where: {
            status: 'pending',
            OR: [{ organizationId: orgId }, { contractorOrgId: orgId }],
          },
          select: { createdAt: true, organizationId: true, contractorOrgId: true, payload: true },
          take: 200,
        })
      )
        .filter((r) => {
          const mine = r.organizationId === orgId ? 'provider' : 'contractor';
          return SIDE(r.payload) !== mine;
        })
        .map((r) => ({
          at: r.createdAt,
          orgId: r.organizationId === orgId ? r.contractorOrgId : r.organizationId,
        })),
  },
  {
    // A store asked to change an order; the seller answers.
    kind: 'orders.change',
    can: 'orders.acceptAdditions',
    load: async (tx, orgId) =>
      (
        await tx.orderChangeRequest.findMany({
          where: { organizationId: orgId, status: 'open' },
          select: { createdAt: true, contractorOrgId: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt, orgId: r.contractorOrgId })),
  },
  {
    // F-001: a store sent a payment; the seller approves it.
    kind: 'payments.review',
    can: 'payments.review',
    load: async (tx, orgId) =>
      (
        await tx.payment.findMany({
          where: { organizationId: orgId, status: 'pending', origin: 'contractor' },
          select: { createdAt: true, contractorOrgId: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt, orgId: r.contractorOrgId })),
  },
  {
    // The supplier logged a payment; the store confirms it.
    kind: 'payments.confirm',
    can: 'payments.confirm',
    load: async (tx, orgId) =>
      (
        await tx.payment.findMany({
          where: { contractorOrgId: orgId, status: 'pending', origin: 'provider' },
          select: { createdAt: true, organizationId: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt, orgId: r.organizationId })),
  },
  {
    // A store asked to buy from this seller.
    kind: 'stores.request',
    can: 'applications.decide',
    load: async (tx, orgId) =>
      (
        await tx.contractorLink.findMany({
          where: { organizationId: orgId, status: 'pending' },
          select: { createdAt: true, contractorOrgId: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt, orgId: r.contractorOrgId })),
  },
  {
    // Someone applied to join the staff.
    kind: 'staff.application',
    can: 'applications.decide',
    load: async (tx, orgId) =>
      (
        await tx.membership.findMany({
          where: { organizationId: orgId, status: 'pending' },
          select: { createdAt: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt })),
  },
  {
    // Decided 2026-12-26 (owner): staff or a manager asked for a shift to be corrected (SHF-5).
    kind: 'shifts.correction',
    can: 'punch.edit',
    load: async (tx, orgId) =>
      (
        await tx.punchChangeRequest.findMany({
          where: { organizationId: orgId, status: 'pending' },
          select: { createdAt: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt })),
  },
  {
    // A store asked to change its business details on the seller's side.
    kind: 'details.change',
    can: 'market.details.decide',
    load: async (tx, orgId) =>
      (
        await tx.partnerDetailChange.findMany({
          where: { organizationId: orgId, status: 'pending' },
          select: { createdAt: true, contractorOrgId: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt, orgId: r.contractorOrgId })),
  },
  {
    // A stock count waits for an admin.
    kind: 'stock.count',
    can: 'market.stock.adjust',
    load: async (tx, orgId) =>
      (
        await tx.stockCount.findMany({
          where: { organizationId: orgId, status: 'pending' },
          select: { submittedAt: true },
          take: 200,
        })
      ).map((r) => ({ at: r.submittedAt })),
  },
  {
    // HC-6: a client sent a transfer for a purchase.
    kind: 'checkout.transfer',
    can: 'checkout.transfers.review',
    load: async (tx, orgId) =>
      (
        await tx.clientPurchase.findMany({
          where: { organizationId: orgId, status: 'pending_payment', sentAt: { not: null } },
          select: { sentAt: true },
          take: 200,
        })
      ).map((r) => ({ at: r.sentAt! })),
  },
  {
    // A client sent a transfer for coupons.
    kind: 'checkout.coupon',
    can: 'checkout.transfers.review',
    load: async (tx, orgId) =>
      (
        await tx.couponOrder.findMany({
          where: { organizationId: orgId, status: 'pending_payment', sentAt: { not: null } },
          select: { sentAt: true },
          take: 200,
        })
      ).map((r) => ({ at: r.sentAt! })),
  },
  {
    // A client asked for a refund.
    kind: 'checkout.refund',
    can: 'checkout.refund',
    load: async (tx, orgId) =>
      (
        await tx.refundRequest.findMany({
          where: { organizationId: orgId, status: 'pending' },
          select: { createdAt: true },
          take: 200,
        })
      ).map((r) => ({ at: r.createdAt })),
  },
];

@Injectable()
export class ActionsService {
  constructor(private readonly db: DatabaseService) {}

  list(user: AuthUser, org: OrgContext) {
    const sources = SOURCES.filter((s) => orgCan(org, s.can));
    return this.db.run(dbContext(user, org), async (tx) => {
      const found: [ActionKind, Found[]][] = [];
      for (const s of sources) found.push([s.kind, await s.load(tx, org.organizationId)]);
      const ids = [...new Set(found.flatMap(([, f]) => f.map((x) => x.orgId ?? '')))].filter(
        Boolean,
      );
      const orgs = ids.length
        ? await tx.organization.findMany({
            where: { id: { in: ids } },
            select: { id: true, name: true },
          })
        : [];
      const nameOf = new Map(orgs.map((o) => [o.id, o.name]));
      const items: ActionGroup[] = found
        .filter(([, f]) => f.length)
        .map(([kind, f]) => {
          const sorted = [...f].sort((a, b) => a.at.getTime() - b.at.getTime());
          const names = [
            ...new Set(sorted.map((x) => (x.orgId ? nameOf.get(x.orgId) : undefined))),
          ].filter((n): n is string => Boolean(n));
          return {
            kind,
            count: f.length,
            since: sorted[0]!.at.toISOString(),
            names: names.slice(0, 3),
          };
        })
        .sort((a, b) => a.since.localeCompare(b.since));
      return { items, total: items.reduce((n, g) => n + g.count, 0) };
    });
  }
}
