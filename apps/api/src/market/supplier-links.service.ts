import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { TYPE_LABEL } from '../common/org-types';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import { type DisconnectSupplierInput } from './supplier-links.schemas';

/**
 * Decided 2026-12-22 (owner): "Disconnecting Suppliers, so that they don't show in Suppliers tab,
 * but still be accessible for old records in Find Suppliers page."
 *
 * - A store admin disconnects an approved (or still pending) supplier. The link gets status
 *   'disconnected': every place that needs an approved link (catalog, ordering, reminders, order
 *   prompts, chat) stops for it, so nothing new happens by mistake.
 * - Old records stay: orders, deliveries and invoices belong to the pair, not the link, and the
 *   money screens accept a disconnected link, so both sides still see and settle what is owed.
 * - Refused while an order for today or later is still open: cancel it, or let it be delivered.
 * - Connecting again is the usual "Ask to buy from them"; the supplier approves it as before.
 * - Audited; the supplier's admins are told.
 */
@Injectable()
export class SupplierLinksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  disconnect(user: AuthUser, org: OrgContext, supplierId: string, input: DisconnectSupplierInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      if (org.organizationType !== 'contractor') throw Errors.forbidden();
      const link = await tx.contractorLink.findFirst({
        where: {
          organizationId: supplierId,
          contractorOrgId: org.organizationId,
          status: { in: ['pending', 'approved'] },
        },
        include: { bakery: { select: { name: true, timezone: true } } },
      });
      if (!link) throw Errors.notFound('Supplier');
      const today = localDate(link.bakery.timezone);
      // Open: placed for today or later, and not delivered yet (no completed delivery that day).
      const from = new Date(`${today}T00:00:00Z`);
      const pair = { organizationId: supplierId, contractorOrgId: org.organizationId };
      // One query at a time: this runs inside an interactive transaction.
      const placed = await tx.order.findMany({
        where: { ...pair, status: 'placed', deliveryDate: { gte: from } },
        select: { deliveryDate: true },
      });
      const delivered = await tx.delivery.findMany({
        where: { ...pair, deliveryDate: { gte: from }, status: { not: 'draft' } },
        select: { deliveryDate: true },
      });
      const done = new Set(delivered.map((d) => d.deliveryDate.getTime()));
      const open = placed.filter((o) => !done.has(o.deliveryDate.getTime())).length;
      if (open)
        throw Errors.conflict(
          'OPEN_ORDERS',
          `${open} order(s) with this supplier are still open. Cancel them or wait for the delivery, then disconnect.`,
        );
      const now = new Date();
      const updated = await tx.contractorLink.updateMany({
        where: { id: link.id, version: link.version, status: link.status },
        data: {
          status: 'disconnected',
          disconnectedAt: now,
          disconnectedById: user.userId,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'contractor_link.disconnect',
        entity: 'contractor_link',
        entityId: link.id,
        before: { status: link.status },
        after: { status: 'disconnected', reason: input.reason ?? null },
      });
      const store = await tx.organization.findUnique({
        where: { id: org.organizationId },
        select: { name: true },
      });
      // The supplier's admins are read inside the supplier's organization (RLS).
      await switchOrganization(tx, supplierId);
      try {
        await this.notifications.notify(tx, {
          organizationId: supplierId,
          userIds: await this.notifications.admins(tx, supplierId),
          type: 'supplier.disconnected',
          payload: { storeId: org.organizationId, storeName: store?.name ?? '' },
        });
      } finally {
        await switchOrganization(tx, org.organizationId);
      }
      return { linkId: link.id, status: 'disconnected' as const, disconnectedAt: now };
    });
  }

  /** Suppliers this store disconnected (and is not connected to again), newest first. */
  disconnected(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const gone = await tx.contractorLink.findMany({
        where: { contractorOrgId: org.organizationId, status: 'disconnected' },
        orderBy: { disconnectedAt: 'desc' },
        include: {
          bakery: {
            select: { id: true, name: true, type: true, phone: true, address: true, logoKey: true },
          },
        },
      });
      const open = await tx.contractorLink.findMany({
        where: { contractorOrgId: org.organizationId, status: { in: ['pending', 'approved'] } },
        select: { organizationId: true },
      });
      const linked = new Set(open.map((l) => l.organizationId));
      const seen = new Set<string>();
      const items = [];
      for (const l of gone) {
        if (linked.has(l.organizationId) || seen.has(l.organizationId)) continue;
        seen.add(l.organizationId);
        const { logoKey, type, ...o } = l.bakery;
        items.push({
          linkId: l.id,
          organization: {
            ...o,
            type,
            typeLabel: TYPE_LABEL[type],
            logoUrl: logoKey ? await this.storage.signedUrl(logoKey) : null,
          },
          disconnectedAt: l.disconnectedAt,
        });
      }
      return { items };
    });
  }
}
