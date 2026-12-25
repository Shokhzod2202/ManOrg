import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { byProductOrder, productOrder, RUNS_STORE } from '../common/memberships';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type InvoiceLang, renderInvoicePdf } from '../finance/invoice-pdf';
import { unitPriceAt } from '../finance/pricing';
import { priceForTier, tierForBuyer } from '../market/tier-pricing';
import { NotificationsService } from '../notifications/notifications.service';
import { OrdersService } from './orders.service';

export interface HandlingInput {
  version: number;
  expectedTime?: string | null;
  driverId?: string | null;
  loaderId?: string | null;
}

const isoOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Decided 2026-12-10 (owner): a distributor processes each store's order on its own page. Process
 * moves it from New orders to Open orders; the page sets the expected delivery time for this order
 * (empty: the store's usual time), who drives and loads it, shows the pick list (product code,
 * name, amount, boxes) and gives the order's invoice. Every change is audited; the driver and
 * loader are told, and the store is told the expected time.
 */
@Injectable()
export class OrderProcessingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly orders: OrdersService,
  ) {}

  process(user: AuthUser, org: OrgContext, id: string) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await this.find(tx, org, id);
      if (!o.processingAt) {
        const at = new Date();
        await tx.order.update({
          where: { id },
          data: { processingAt: at, processingById: user.userId, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'order.process',
          entity: 'order',
          entityId: id,
          before: { processingAt: null },
          after: { processingAt: at },
        });
      }
      return this.orders.present(tx, id);
    });
  }

  setHandling(user: AuthUser, org: OrgContext, id: string, input: HandlingInput) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await this.find(tx, org, id);
      if (o.version !== input.version) throw Errors.versionConflict();
      if (o.status !== 'placed')
        throw Errors.conflict('ORDER_CANCELLED', 'This order is cancelled.');
      for (const [field, uid] of [
        ['driverId', input.driverId],
        ['loaderId', input.loaderId],
      ] as const) {
        if (!uid) continue;
        const m = await tx.membership.findFirst({
          where: { organizationId: org.organizationId, userId: uid, status: 'active' },
          select: { id: true },
        });
        if (!m) throw Errors.validation({ [field]: ['Choose someone who works here.'] });
      }
      const data = {
        ...(input.expectedTime !== undefined ? { expectedTime: input.expectedTime } : {}),
        ...(input.driverId !== undefined ? { driverId: input.driverId } : {}),
        ...(input.loaderId !== undefined ? { loaderId: input.loaderId } : {}),
      };
      const r = await tx.order.updateMany({
        where: { id, version: input.version },
        data: {
          ...data,
          // Handling an order means it is being processed.
          ...(o.processingAt ? {} : { processingAt: new Date(), processingById: user.userId }),
          version: { increment: 1 },
        },
      });
      if (r.count !== 1) throw Errors.versionConflict();
      const before = { expectedTime: o.expectedTime, driverId: o.driverId, loaderId: o.loaderId };
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'order.handling',
        entity: 'order',
        entityId: id,
        before,
        after: { ...before, ...data },
      });
      const date = isoOf(o.deliveryDate);
      const store = await tx.organization.findUnique({
        where: { id: o.contractorOrgId },
        select: { name: true },
      });
      for (const [uid, was, job] of [
        [input.driverId, o.driverId, 'driver'],
        [input.loaderId, o.loaderId, 'loader'],
      ] as const) {
        if (!uid || uid === was) continue;
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: [uid],
          type: 'order.assigned',
          payload: { orderId: id, job, deliveryDate: date, storeName: store?.name ?? '' },
        });
      }
      if (input.expectedTime !== undefined && input.expectedTime !== o.expectedTime) {
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: await this.storeAdmins(tx, o.contractorOrgId, org.organizationId),
          audienceOrgId: o.contractorOrgId,
          type: 'order.expected_time',
          payload: { orderId: id, deliveryDate: date, time: input.expectedTime ?? '' },
        });
      }
      return this.orders.present(tx, id);
    });
  }

  /**
   * What to take from the warehouse: code, unit barcode, name, amount and whole boxes, in product
   * order. Decided 2026-12-11 (owner): the barcode is there so the list can be pasted into a
   * store's inventory app; it is the product's unit barcode (one scan counts one unit, so it
   * matches the amount in units), the oldest when there are several, and null when the product
   * only has box barcodes or none.
   */
  pickList(user: AuthUser, org: OrgContext, id: string) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await this.find(tx, org, id);
      const lines = await tx.orderLine.findMany({ where: { orderId: id } });
      const ids = lines.map((l) => l.productId);
      const products = await tx.product.findMany({
        where: { id: { in: ids }, organizationId: org.organizationId },
        select: { id: true, productCode: true, caseQuantity: true },
      });
      const by = new Map(products.map((p) => [p.id, p]));
      const unitBarcodes = await tx.productBarcode.findMany({
        where: { productId: { in: ids }, organizationId: org.organizationId, unitsPerScan: 1 },
        orderBy: [{ createdAt: 'asc' }, { barcode: 'asc' }],
        select: { productId: true, barcode: true },
      });
      const barcodeOf = new Map<string, string>();
      for (const b of unitBarcodes) {
        if (!barcodeOf.has(b.productId)) barcodeOf.set(b.productId, b.barcode);
      }
      const rank = await productOrder(
        tx,
        org.organizationId,
        lines.map((l) => l.productId),
      );
      const items = byProductOrder(lines, rank).map((l) => {
        const p = by.get(l.productId);
        const box = p?.caseQuantity && p.caseQuantity > 1 ? p.caseQuantity : null;
        return {
          productId: l.productId,
          code: p?.productCode ?? null,
          barcode: barcodeOf.get(l.productId) ?? null,
          name: l.productName,
          quantity: l.quantity,
          caseQuantity: box,
          boxes: box ? Math.floor(l.quantity / box) : null,
          loose: box ? l.quantity % box : null,
        };
      });
      return { orderId: id, deliveryDate: isoOf(o.deliveryDate), items };
    });
  }

  /** The order as an invoice estimate: ordered amounts at the store's prices today. */
  invoicePdf(user: AuthUser, org: OrgContext, id: string, lang: InvoiceLang) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await this.find(tx, org, id);
      const lines = await tx.orderLine.findMany({ where: { orderId: id } });
      const rank = await productOrder(
        tx,
        org.organizationId,
        lines.map((l) => l.productId),
      );
      const tier = await tierForBuyer(tx, org.organizationId, o.contractorOrgId);
      const at = new Date();
      const priced = [];
      let total = 0;
      for (const l of byProductOrder(lines, rank)) {
        const anchor = await unitPriceAt(tx, l.productId, at);
        const unit = await priceForTier(tx, tier, l.productId, anchor, at);
        const value = unit === null ? null : unit * l.quantity;
        total += value ?? 0;
        priced.push({
          productName: l.productName,
          deliveredQuantity: l.quantity,
          unitPrice: unit,
          lineValue: value,
        });
      }
      const parties = await tx.organization.findMany({
        where: { id: { in: [o.organizationId, o.contractorOrgId] } },
        select: { id: true, name: true, address: true, phone: true, businessNumber: true },
      });
      const party = (pid: string) => parties.find((p) => p.id === pid) ?? { name: '' };
      const date = isoOf(o.deliveryDate);
      const number = `ORD-${date.replaceAll('-', '')}-${o.id.slice(0, 4).toUpperCase()}`;
      const pdf = await renderInvoicePdf(
        {
          number,
          deliveryDate: date,
          status: 'ordered',
          supplier: party(o.organizationId),
          billTo: party(o.contractorOrgId),
          lines: priced,
          totalValue: total,
          paidValue: 0,
          remainingValue: total,
          issuedAt: at,
        },
        lang,
      );
      return { fileName: `${number}.pdf`, pdf };
    });
  }

  private async find(tx: Tx, org: OrgContext, id: string) {
    const o = await tx.order.findFirst({ where: { id, organizationId: org.organizationId } });
    if (!o) throw Errors.notFound('Order');
    return o;
  }

  private async storeAdmins(tx: Tx, storeId: string, back: string) {
    await switchOrganization(tx, storeId);
    const admins = await tx.membership.findMany({
      where: { organizationId: storeId, status: 'active', ...RUNS_STORE },
      select: { userId: true },
    });
    await switchOrganization(tx, back);
    return admins.map((a) => a.userId);
  }

  private assertDistributor(org: OrgContext) {
    if (org.organizationType !== 'distributor') throw Errors.forbidden();
  }
}
