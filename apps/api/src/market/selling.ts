import { type AuditActor, type AuditService } from '../audit/audit.service';
import { type Tx } from '../database/prisma-client';

/**
 * Decided 2026-12-29 (owner): "when we stock in or log count from scanner, it should automatically
 * be as Selling again". Goods taken in, or counted on the shelf, are sold again; products that
 * were never stopped are left alone. Runs in the store's row-level security context, in the same
 * transaction as the stock change, and each product that comes back is audited.
 */
export async function sellAgain(
  tx: Tx,
  audit: AuditService,
  o: { organizationId: string; actor: AuditActor; productIds: string[]; reason: string },
): Promise<void> {
  if (!o.productIds.length) return;
  const stopped = await tx.product.findMany({
    where: {
      organizationId: o.organizationId,
      id: { in: [...new Set(o.productIds)] },
      sellingStoppedAt: { not: null },
    },
    select: { id: true, sellingStoppedAt: true },
  });
  for (const p of stopped) {
    await tx.product.update({ where: { id: p.id }, data: { sellingStoppedAt: null } });
    await audit.record(tx, {
      organizationId: o.organizationId,
      actor: o.actor,
      action: 'product.selling.start',
      entity: 'product',
      entityId: p.id,
      before: { sellingStoppedAt: p.sellingStoppedAt },
      after: { sellingStoppedAt: null, reason: o.reason },
    });
  }
}
