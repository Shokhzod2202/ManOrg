import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { countCatalogOrder } from './catalog-links.service';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import {
  type CloseDraftInput,
  type DraftLine as Line,
  type SaveDraftInput,
} from './order-drafts.schemas';

type Supplier = { id: string; name: string; manual: boolean };

/**
 * Decided 2026-12-08 (owner): the truck. Like a cart in an online shop: a person saves an order
 * they started, one per supplier, and finishes it later. Saving again replaces the lines; saving
 * none, discarding or placing the order closes it (closed_at), so nothing is deleted. Saves and
 * closes are audited.
 *
 * Decided 2026-12-27 (owner): a Manual supplier's order can wait on the truck too. The draft then
 * holds the Manual supplier's id in `supplierOrgId` and its list items' ids as the lines'
 * `productId`, with quantities in what that supplier sells by (boxes or pieces).
 */
@Injectable()
export class OrderDraftsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.orderDraft.findMany({
        where: { organizationId: org.organizationId, userId: user.userId, closedAt: null },
        orderBy: { updatedAt: 'desc' },
      });
      const suppliers = await this.suppliers(tx, org.organizationId);
      return {
        items: rows
          // A supplier no longer linked, or an archived Manual supplier, drops out of the truck.
          .filter((r) => suppliers.has(r.supplierOrgId))
          .map((r) => this.present(r, suppliers.get(r.supplierOrgId)!)),
      };
    });
  }

  save(user: AuthUser, org: OrgContext, supplierId: string, input: SaveDraftInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const supplier = (await this.suppliers(tx, org.organizationId)).get(supplierId);
      if (!supplier) throw Errors.notFound('Supplier');
      const lines = merge(input.lines);
      const open = await tx.orderDraft.findFirst({
        where: {
          organizationId: org.organizationId,
          userId: user.userId,
          supplierOrgId: supplierId,
          closedAt: null,
        },
      });
      if (!lines.length) {
        if (open) await this.close(tx, user, org, open.id, 'discarded');
        return { draft: null };
      }
      const deliveryDate =
        input.deliveryDate === undefined
          ? (open?.deliveryDate ?? null)
          : input.deliveryDate
            ? new Date(`${input.deliveryDate}T00:00:00Z`)
            : null;
      const row = open
        ? await tx.orderDraft.update({
            where: { id: open.id },
            data: { lines, deliveryDate, version: { increment: 1 } },
          })
        : await tx.orderDraft.create({
            data: {
              organizationId: org.organizationId,
              userId: user.userId,
              supplierOrgId: supplierId,
              lines,
              deliveryDate,
            },
          });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'order_draft.save',
        entity: 'order_draft',
        entityId: row.id,
        before: open ? { lines: open.lines } : null,
        after: { supplierOrgId: supplierId, lines },
      });
      return { draft: this.present(row, supplier) };
    });
  }

  discard(user: AuthUser, org: OrgContext, id: string, input: CloseDraftInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.close(tx, user, org, id, input.reason);
      return { ok: true };
    });
  }

  private async close(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    id: string,
    reason: 'discarded' | 'placed',
  ) {
    const row = await tx.orderDraft.findFirst({
      where: { id, organizationId: org.organizationId, userId: user.userId },
    });
    if (!row) throw Errors.notFound('Saved order');
    if (row.closedAt) return;
    await tx.orderDraft.update({
      where: { id },
      data: { closedAt: new Date(), closedReason: reason, version: { increment: 1 } },
    });
    // CAT-9: an order that started on a catalog link counts for the distributor's link.
    if (reason === 'placed' && row.source === 'catalog_link')
      await countCatalogOrder(tx, org.organizationId, row.supplierOrgId);
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: `order_draft.${reason === 'placed' ? 'placed' : 'discard'}`,
      entity: 'order_draft',
      entityId: id,
      before: { lines: row.lines },
      after: { closedReason: reason },
    });
  }

  /** The suppliers this organization buys from (approved links and Manual suppliers), by id. */
  private async suppliers(tx: Tx, me: string) {
    const links = await tx.contractorLink.findMany({
      where: { status: 'approved', contractorOrgId: me },
      include: { bakery: { select: { id: true, name: true } } },
    });
    // Other stores' public Manual suppliers are readable, so the store is named here.
    const own = await tx.customSupplier.findMany({
      where: { organizationId: me, archivedAt: null, mergedIntoOrgId: null },
      select: { id: true, name: true },
    });
    return new Map<string, Supplier>([
      ...links.map((l) => [l.bakery.id, { ...l.bakery, manual: false }] as const),
      ...own.map((s) => [s.id, { ...s, manual: true }] as const),
    ]);
  }

  private present(
    r: {
      id: string;
      supplierOrgId: string;
      lines: unknown;
      deliveryDate: Date | null;
      updatedAt: Date;
    },
    supplier: Supplier,
  ) {
    const lines = r.lines as Line[];
    return {
      id: r.id,
      supplier,
      lines,
      lineCount: lines.length,
      estimatedTotal: lines.reduce((s, l) => s + (l.unitPrice ?? 0) * l.quantity, 0),
      deliveryDate: r.deliveryDate?.toISOString().slice(0, 10) ?? null,
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}

/** The same product twice becomes one line with the quantities added. */
function merge(lines: Line[]): Line[] {
  const by = new Map<string, Line>();
  for (const l of lines) {
    const had = by.get(l.productId);
    by.set(l.productId, had ? { ...l, quantity: had.quantity + l.quantity } : l);
  }
  return [...by.values()];
}
