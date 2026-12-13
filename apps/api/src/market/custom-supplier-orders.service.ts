import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { StorageService } from '../storage/storage.service';
import {
  type PlaceCustomOrderInput,
  type UpdateCustomOrderInput,
} from './custom-supplier-orders.schemas';
import { itemBarcode } from './custom-suppliers.service';

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

const LINE_INCLUDE = {
  item: {
    select: {
      imageKey: true,
      product: {
        select: {
          imageUrl: true,
          barcodes: {
            select: { barcode: true, unitsPerScan: true },
            orderBy: { createdAt: 'asc' as const },
          },
        },
      },
    },
  },
} as const;

type LineRow = {
  id: string;
  itemId: string;
  productId: string;
  name: string;
  unit: string;
  unitsPerBox: number;
  quantity: number;
  price: number | null;
  item: {
    imageKey: string | null;
    product: { imageUrl: string; barcodes: { barcode: string; unitsPerScan: number }[] };
  };
};

type OrderRow = {
  id: string;
  supplierId: string;
  number: number;
  pickupOn: Date;
  note: string | null;
  status: string;
  createdAt: Date;
  version: number;
  supplier: { name: string };
  lines: { quantity: number; price: number | null }[];
};

type FullOrder = Omit<OrderRow, 'supplier' | 'lines'> & {
  supplier: { name: string; phone: string | null };
  lines: LineRow[];
};

/** What the priced lines add up to, and how many lines have no price yet. */
function totals(lines: { quantity: number; price: number | null }[]) {
  return {
    lineCount: lines.length,
    total: lines.reduce((sum, l) => sum + (l.price ?? 0) * l.quantity, 0),
    unpricedLines: lines.filter((l) => l.price === null).length,
  };
}

/**
 * Decided 2026-12-13 (owner): a store orders from one of its own suppliers like from a
 * distributor: it picks quantities of the items on that supplier's list and a pickup day, and the
 * order is kept as an invoice. Each line keeps the item's name, unit and price as they were when
 * ordered, so the invoice does not change later. A placed order can still be changed or
 * cancelled; nothing is deleted. Store admins only; every change is audited.
 */
@Injectable()
export class CustomSupplierOrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  private summary(o: OrderRow) {
    return {
      id: o.id,
      supplierId: o.supplierId,
      supplierName: o.supplier.name,
      number: o.number,
      pickupOn: iso(o.pickupOn),
      note: o.note,
      status: o.status as 'placed' | 'cancelled' | 'received',
      placedAt: o.createdAt.toISOString(),
      ...totals(o.lines),
      version: o.version,
    };
  }

  private async line(l: LineRow) {
    const key = l.item.imageKey || l.item.product.imageUrl || null;
    return {
      id: l.id,
      itemId: l.itemId,
      productId: l.productId,
      name: l.name,
      barcode: itemBarcode(l.item.product.barcodes),
      imageUrl: key ? await this.storage.signedUrl(key) : null,
      unit: l.unit as 'box' | 'piece',
      unitsPerBox: l.unitsPerBox,
      quantity: l.quantity,
      pieces: l.quantity * l.unitsPerBox,
      price: l.price,
      amount: l.price === null ? null : l.price * l.quantity,
    };
  }

  /** The supplier's orders, newest first. */
  list(user: AuthUser, org: OrgContext, supplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.supplier(tx, org, supplierId);
      const rows = await tx.customSupplierOrder.findMany({
        where: { organizationId: org.organizationId, supplierId },
        orderBy: { number: 'desc' },
        take: 100,
        include: { supplier: { select: { name: true } }, lines: true },
      });
      return { items: rows.map((o) => this.summary(o)) };
    });
  }

  place(user: AuthUser, org: OrgContext, supplierId: string, input: PlaceCustomOrderInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.supplier(tx, org, supplierId);
      if (s.archivedAt)
        throw Errors.conflict('SUPPLIER_ARCHIVED', 'Bring this supplier back before ordering.');
      await this.assertPickupDay(tx, org, input.pickupOn);
      const data = await this.lineData(tx, org, supplierId, input.lines);
      const last = await tx.customSupplierOrder.aggregate({
        where: { organizationId: org.organizationId, supplierId },
        _max: { number: true },
      });
      const order = await tx.customSupplierOrder.create({
        data: {
          organizationId: org.organizationId,
          supplierId,
          number: (last._max.number ?? 0) + 1,
          pickupOn: day(input.pickupOn),
          note: input.note ?? null,
          createdById: user.userId,
        },
      });
      await tx.customSupplierOrderLine.createMany({
        data: data.map((d) => ({ ...d, orderId: order.id })),
      });
      const after = await this.load(tx, org, order.id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier_order.place',
        entity: 'custom_supplier_order',
        entityId: order.id,
        after: this.auditView(after),
      });
      return this.detail(tx, org, after);
    });
  }

  /** The order as an invoice: the store, the supplier, every line and the totals. */
  get(user: AuthUser, org: OrgContext, orderId: string) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.detail(tx, org, await this.load(tx, org, orderId)),
    );
  }

  update(
    user: AuthUser,
    org: OrgContext,
    orderId: string,
    version: number,
    input: UpdateCustomOrderInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.load(tx, org, orderId);
      if (before.status !== 'placed')
        throw Errors.conflict('ORDER_CLOSED', 'This order can no longer be changed.');
      if (input.pickupOn !== undefined) await this.assertPickupDay(tx, org, input.pickupOn);
      const result = await tx.customSupplierOrder.updateMany({
        where: { id: orderId, organizationId: org.organizationId, version },
        data: {
          ...(input.pickupOn !== undefined ? { pickupOn: day(input.pickupOn) } : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
          ...(input.cancelled === true ? { status: 'cancelled', cancelledAt: new Date() } : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      if (input.lines && !input.cancelled) {
        const data = await this.lineData(tx, org, before.supplierId, input.lines);
        await tx.customSupplierOrderLine.deleteMany({
          where: { organizationId: org.organizationId, orderId },
        });
        await tx.customSupplierOrderLine.createMany({
          data: data.map((d) => ({ ...d, orderId })),
        });
      }
      const after = await this.load(tx, org, orderId);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: input.cancelled ? 'custom_supplier_order.cancel' : 'custom_supplier_order.update',
        entity: 'custom_supplier_order',
        entityId: orderId,
        before: this.auditView(before),
        after: this.auditView(after),
      });
      return this.detail(tx, org, after);
    });
  }

  private async detail(tx: Tx, org: OrgContext, o: FullOrder) {
    const store = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { name: true, phone: true, address: true },
    });
    return {
      ...this.summary(o),
      supplierPhone: o.supplier.phone,
      store,
      lines: await Promise.all(o.lines.map((l) => this.line(l))),
    };
  }

  private async load(tx: Tx, org: OrgContext, orderId: string): Promise<FullOrder> {
    const o = await tx.customSupplierOrder.findFirst({
      where: { id: orderId, organizationId: org.organizationId },
      include: {
        supplier: { select: { name: true, phone: true } },
        lines: { orderBy: { sortOrder: 'asc' }, include: LINE_INCLUDE },
      },
    });
    if (!o) throw Errors.notFound('Order');
    return o;
  }

  private async supplier(tx: Tx, org: OrgContext, id: string) {
    const s = await tx.customSupplier.findFirst({
      where: { id, organizationId: org.organizationId },
      select: { id: true, archivedAt: true },
    });
    if (!s) throw Errors.notFound('Supplier');
    return s;
  }

  /** Pickup is today or later, in the store's own time zone. */
  private async assertPickupDay(tx: Tx, org: OrgContext, pickupOn: string) {
    const { timezone } = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { timezone: true },
    });
    if (pickupOn < localDate(timezone))
      throw Errors.validation({ pickupOn: ['Pick today or a later day.'] });
  }

  /** Lines for the chosen items, with each item's name, unit and price as they are now. */
  private async lineData(
    tx: Tx,
    org: OrgContext,
    supplierId: string,
    lines: { itemId: string; quantity: number }[],
  ) {
    const items = await tx.customSupplierItem.findMany({
      where: {
        organizationId: org.organizationId,
        supplierId,
        id: { in: lines.map((l) => l.itemId) },
        archivedAt: null,
        product: { deletedAt: null },
      },
      include: { product: { select: { name: true } } },
    });
    const byId = new Map(items.map((i) => [i.id, i]));
    const missing = lines.filter((l) => !byId.has(l.itemId));
    if (missing.length)
      throw Errors.validation({
        lines: [`Not on this supplier's list: ${missing.map((m) => m.itemId).join(', ')}`],
      });
    return lines.map((l, idx) => {
      const i = byId.get(l.itemId)!;
      return {
        organizationId: org.organizationId,
        itemId: i.id,
        productId: i.productId,
        name: i.product.name,
        unit: i.unit,
        unitsPerBox: i.unitsPerBox,
        quantity: l.quantity,
        price: i.price,
        sortOrder: idx,
      };
    });
  }

  private auditView(
    o: { pickupOn: Date; note: string | null; status: string } & {
      lines: { name: string; quantity: number; unit: string; price: number | null }[];
    },
  ) {
    return {
      pickupOn: iso(o.pickupOn),
      note: o.note,
      status: o.status,
      lines: o.lines.map((l) => ({
        name: l.name,
        quantity: l.quantity,
        unit: l.unit,
        price: l.price,
      })),
    };
  }
}
