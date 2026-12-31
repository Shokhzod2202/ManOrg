import { Injectable } from '@nestjs/common';
import { actorFor, type AuditActor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import { catalogTokenOrg, newCatalogToken } from './catalog-links.service';
import {
  type CorrectCustomOrderInput,
  type PlaceCustomOrderInput,
  type ReceiveCustomOrderInput,
  type SupplierOrderInput,
  type UpdateCustomOrderInput,
} from './custom-supplier-orders.schemas';
import { type CustomUnit, soldBy } from './custom-item-units';
import { allCodes, itemBarcode, itemName, ON_LIST } from './custom-suppliers.service';
import { type PosStatus, posStatus } from './pos-status';
import { sellAgain } from './selling';
import { addStock, resolveLocation } from './stock-ledger';
import { queueSupplierOrderPost } from '../telegram/supplier-order-posts';

/** The supplier has no account: changes made on the order link name the system stand-in. */
const SYSTEM: AuditActor = { type: 'user', id: '00000000-0000-4000-8000-000000000000' };

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

const LINE_INCLUDE = {
  item: {
    select: {
      productId: true,
      supplierName: true,
      imageKey: true,
      barcodes: true,
      product: {
        select: {
          name: true,
          imageUrl: true,
          deletedAt: true,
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
  productId: string | null;
  name: string;
  unit: string;
  unitsPerBox: number;
  quantity: number;
  price: number | null;
  supplierQuantity: number | null;
  outOfStock: boolean;
  supplierPrice: number | null;
  receivedPieces: number | null;
  billedPieces: number | null;
  item: {
    productId: string | null;
    supplierName: string | null;
    imageKey: string | null;
    barcodes: unknown;
    product: {
      name: string;
      imageUrl: string;
      deletedAt: Date | null;
      barcodes: { barcode: string; unitsPerScan: number }[];
    } | null;
  };
};

/** The store's product a line goes into stock as: the one its item is linked to now, if any. */
const stockProduct = (l: LineRow) => l.item.productId;

type OrderRow = {
  id: string;
  supplierId: string;
  number: number;
  pickupOn: Date;
  note: string | null;
  status: string;
  createdAt: Date;
  version: number;
  shareToken: string | null;
  supplierUpdatedAt: Date | null;
  supplierNote: string | null;
  receivedAt: Date | null;
  supplier: { name: string };
  lines: BilledLine[];
};

type BilledLine = PricedLine & {
  unitsPerBox: number;
  receivedPieces: number | null;
  billedPieces: number | null;
};

type PricedLine = {
  quantity: number;
  price: number | null;
  supplierQuantity: number | null;
  outOfStock: boolean;
  supplierPrice: number | null;
};

/**
 * What a line comes to once the supplier has looked at it: their quantity when they changed it
 * (none when out of stock), and their price, else the store's.
 */
function settled(l: PricedLine) {
  const quantity = l.outOfStock ? 0 : (l.supplierQuantity ?? l.quantity);
  const unitPrice = l.supplierPrice ?? l.price;
  return { quantity, unitPrice, amount: unitPrice === null ? null : unitPrice * quantity };
}

/**
 * The pieces that count as owed after a correction of a received order: the corrected quantity,
 * when it changed. A correction of the price alone keeps what was counted when the goods came.
 */
function billedAfter(was: LineRow, l: { quantity?: number; outOfStock?: boolean }) {
  const now = settled({
    ...was,
    ...(l.quantity !== undefined ? { supplierQuantity: l.quantity } : {}),
    ...(l.outOfStock !== undefined ? { outOfStock: l.outOfStock } : {}),
  }).quantity;
  return now === settled(was).quantity
    ? (was.billedPieces ?? was.receivedPieces)
    : now * was.unitsPerBox;
}

/**
 * What a received order counts for as owed (issue 167): the pieces that count, at the line's price.
 * Null until it is taken into stock.
 */
function owedFor(o: { status: string; lines: BilledLine[] }) {
  if (o.status !== 'received') return null;
  return o.lines.reduce((sum, l) => {
    const price = l.supplierPrice ?? l.price ?? 0;
    return sum + Math.round((price * (l.billedPieces ?? l.receivedPieces ?? 0)) / l.unitsPerBox);
  }, 0);
}

type FullOrder = Omit<OrderRow, 'supplier' | 'lines'> & {
  supplier: { name: string; phone: string | null };
  lines: LineRow[];
};

/** What the priced lines add up to, and how many lines still coming have no price yet. */
function totals(lines: PricedLine[]) {
  const s = lines.map(settled);
  return {
    lineCount: lines.length,
    total: s.reduce((sum, l) => sum + (l.amount ?? 0), 0),
    unpricedLines: s.filter((l) => l.unitPrice === null && l.quantity > 0).length,
  };
}

const sharePath = (token: string | null) => (token ? `/o/${token}` : null);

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
    private readonly notifications: NotificationsService,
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
      owed: owedFor(o),
      sharePath: sharePath(o.shareToken),
      supplierUpdatedAt: o.supplierUpdatedAt?.toISOString() ?? null,
      supplierNote: o.supplierNote,
      receivedAt: o.receivedAt?.toISOString() ?? null,
      version: o.version,
    };
  }

  private async line(l: LineRow, pos?: PosStatus) {
    const key = l.item.imageKey || l.item.product?.imageUrl || null;
    const productId = stockProduct(l);
    const s = settled(l);
    return {
      id: l.id,
      itemId: l.itemId,
      // Decided 2026-12-30 (owner, issue 209): the product it goes into stock as; null when the
      // store has none, and what is unregistered is said.
      productId,
      ...(pos ? { stockStatus: pos.of(productId) } : {}),
      name: l.name,
      productName: l.item.product?.name ?? itemName(l.item),
      barcode: itemBarcode(allCodes(l.item)),
      imageUrl: key ? await this.storage.signedUrl(key) : null,
      unit: l.unit as 'box' | 'piece',
      unitsPerBox: l.unitsPerBox,
      quantity: l.quantity,
      price: l.price,
      supplierQuantity: l.supplierQuantity,
      outOfStock: l.outOfStock,
      supplierPrice: l.supplierPrice,
      finalQuantity: s.quantity,
      pieces: s.quantity * l.unitsPerBox,
      unitPrice: s.unitPrice,
      amount: s.amount,
      receivedPieces: l.receivedPieces,
    };
  }

  /** The supplier's orders, newest first. */
  list(user: AuthUser, org: OrgContext, supplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.supplier(tx, org, supplierId);
      return { items: await this.listIn(tx, org, supplierId, 100) };
    });
  }

  /** The latest orders of one supplier; also read by the supplier that looks after the list. */
  async listIn(tx: Tx, org: OrgContext, supplierId: string, take: number) {
    const rows = await tx.customSupplierOrder.findMany({
      where: { organizationId: org.organizationId, supplierId },
      orderBy: { number: 'desc' },
      take,
      include: { supplier: { select: { name: true } }, lines: true },
    });
    return rows.map((o) => this.summary(o));
  }

  /**
   * Decided 2026-12-29 (owner, issue 167): the supplier that looks after this list is told in its
   * Haydar app too, beside the Telegram groups.
   */
  private async tellLookingAfter(
    tx: Tx,
    org: OrgContext,
    supplierId: string,
    what: 'placed' | 'changed' | 'cancelled',
    o: FullOrder,
  ) {
    const access = await tx.customSupplierAccess.findFirst({
      where: {
        organizationId: org.organizationId,
        customSupplierId: supplierId,
        status: 'active',
      },
      select: { id: true, supplierOrgId: true },
    });
    if (!access) return;
    const store = await tx.organization.findUnique({
      where: { id: org.organizationId },
      select: { name: true },
    });
    await switchOrganization(tx, access.supplierOrgId);
    await this.notifications.notify(tx, {
      organizationId: access.supplierOrgId,
      userIds: await this.notifications.admins(tx, access.supplierOrgId),
      type: 'order.shared',
      payload: {
        accessId: access.id,
        storeName: store?.name ?? '',
        number: o.number,
        pickupOn: iso(o.pickupOn),
        what,
      },
    });
    await switchOrganization(tx, org.organizationId);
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
          shareToken: newCatalogToken(org.organizationId),
        },
      });
      await tx.customSupplierOrderLine.createMany({
        data: data.map((d) => ({ ...d, orderId: order.id })),
      });
      const after = await this.load(tx, org.organizationId, order.id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier_order.place',
        entity: 'custom_supplier_order',
        entityId: order.id,
        after: this.auditView(after),
      });
      // Decided 2026-12-22 (owner): posted to the Telegram groups connected with this supplier.
      await queueSupplierOrderPost(
        tx,
        org.organizationId,
        supplierId,
        'custom_order.placed',
        after,
      );
      await this.tellLookingAfter(tx, org, supplierId, 'placed', after);
      return this.detail(tx, org, after);
    });
  }

  /** The order as an invoice: the store, the supplier, every line and the totals. */
  get(user: AuthUser, org: OrgContext, orderId: string) {
    return this.db.run(dbContext(user, org), async (tx) =>
      this.detail(tx, org, await this.load(tx, org.organizationId, orderId)),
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
      const before = await this.load(tx, org.organizationId, orderId);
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
        // The store's new quantities stand; what the supplier said about an item (none in
        // stock, their price) stays with that item.
        const kept = new Map(before.lines.map((l) => [l.itemId, l]));
        const data = (
          await this.lineData(tx, org, before.supplierId, input.lines, before.lines)
        ).map((d) => {
          const was = kept.get(d.itemId);
          if (!was) return d;
          // Their price is for a box or for a piece, so it goes when the line changes unit.
          const supplierPrice = was.unit === d.unit ? was.supplierPrice : null;
          return { ...d, outOfStock: was.outOfStock, supplierPrice };
        });
        await tx.customSupplierOrderLine.deleteMany({
          where: { organizationId: org.organizationId, orderId },
        });
        await tx.customSupplierOrderLine.createMany({
          data: data.map((d) => ({ ...d, orderId })),
        });
      }
      const after = await this.load(tx, org.organizationId, orderId);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: input.cancelled ? 'custom_supplier_order.cancel' : 'custom_supplier_order.update',
        entity: 'custom_supplier_order',
        entityId: orderId,
        before: this.auditView(before),
        after: this.auditView(after),
      });
      await queueSupplierOrderPost(
        tx,
        org.organizationId,
        before.supplierId,
        input.cancelled ? 'custom_order.cancelled' : 'custom_order.updated',
        after,
      );
      await this.tellLookingAfter(
        tx,
        org,
        before.supplierId,
        input.cancelled ? 'cancelled' : 'changed',
        after,
      );
      return this.detail(tx, org, after);
    });
  }

  /**
   * Decided 2026-12-14 (owner): the store corrects a Manual supplier's invoice itself, with no
   * request to the supplier, since the supplier has no account to answer one. It sets the same
   * fields the supplier's link does (how many, none in stock, price), while the order is placed
   * or after it was taken into stock. Stock already taken in stays as it was taken; the invoice
   * changes. A cancelled order cannot be corrected. Audited.
   */
  correct(
    user: AuthUser,
    org: OrgContext,
    orderId: string,
    version: number,
    input: CorrectCustomOrderInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.load(tx, org.organizationId, orderId);
      if (before.status === 'cancelled')
        throw Errors.conflict('ORDER_CLOSED', 'A cancelled order cannot be corrected.');
      const byId = new Map(before.lines.map((l) => [l.id, l]));
      if (input.lines.some((l) => !byId.has(l.id)))
        throw Errors.validation({ lines: ['A line is not on this order.'] });
      const result = await tx.customSupplierOrder.updateMany({
        where: { id: orderId, organizationId: org.organizationId, version },
        data: { version: { increment: 1 } },
      });
      if (result.count === 0) throw Errors.versionConflict();
      for (const l of input.lines) {
        const was = byId.get(l.id)!;
        await tx.customSupplierOrderLine.update({
          where: { id: l.id },
          data: {
            ...(l.quantity !== undefined
              ? { supplierQuantity: l.quantity === was.quantity ? null : l.quantity }
              : {}),
            ...(l.outOfStock !== undefined ? { outOfStock: l.outOfStock } : {}),
            ...(l.price !== undefined
              ? { supplierPrice: l.price === was.price ? null : l.price }
              : {}),
            // Issue 167: once taken into stock, a corrected quantity is what the store owes for.
            ...(before.status === 'received' ? { billedPieces: billedAfter(was, l) } : {}),
          },
        });
      }
      const after = await this.load(tx, org.organizationId, orderId);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier_order.correct',
        entity: 'custom_supplier_order',
        entityId: orderId,
        before: this.auditView(before),
        after: this.auditView(after),
      });
      return this.detail(tx, org, after);
    });
  }

  /** The supplier's link for an order; orders placed before links existed get one now. */
  share(user: AuthUser, org: OrgContext, orderId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      let o = await this.load(tx, org.organizationId, orderId);
      if (!o.shareToken) {
        await tx.customSupplierOrder.update({
          where: { id: orderId },
          data: { shareToken: newCatalogToken(org.organizationId) },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'custom_supplier_order.share',
          entity: 'custom_supplier_order',
          entityId: orderId,
          before: { link: false },
          after: { link: true },
        });
        o = await this.load(tx, org.organizationId, orderId);
      }
      return this.detail(tx, org, o);
    });
  }

  /**
   * Decided 2026-12-13 (owner): when the goods arrive the store takes the order into stock. Each
   * line goes to the store's own item it was ordered as, in pieces: by default what is coming
   * (the supplier's quantity, none when out of stock), or how many came. Its cost per piece is the
   * supplier's price, else the store's, divided by the pieces in a box; unpriced lines go in
   * without a cost. A line of an item the store has no product for is received without going into
   * stock (issue 209). The order becomes `received` and can no longer be changed. Audited.
   */
  receive(
    user: AuthUser,
    org: OrgContext,
    orderId: string,
    version: number,
    input: ReceiveCustomOrderInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.load(tx, org.organizationId, orderId);
      if (before.status === 'received')
        throw Errors.conflict('ALREADY_RECEIVED', 'This order is already in stock.');
      if (before.status !== 'placed')
        throw Errors.conflict('ORDER_CLOSED', 'A cancelled order cannot be taken into stock.');
      const given = new Map(input.lines.map((l) => [l.id, l]));
      if (input.lines.some((l) => !before.lines.some((b) => b.id === l.id)))
        throw Errors.validation({ lines: ['A line is not on this order.'] });
      const plan = before.lines.map((l) => {
        const s = settled(l);
        const g = given.get(l.id);
        return {
          line: l,
          pieces: g?.pieces ?? s.quantity * l.unitsPerBox,
          unitCost: s.unitPrice === null ? null : Math.round(s.unitPrice / l.unitsPerBox),
          expiresOn: g?.expiresOn,
          lotCode: g?.lotCode,
        };
      });
      const taking = plan.filter((p) => p.pieces > 0);
      if (!taking.length) throw Errors.validation({ lines: ['Enter how many pieces came.'] });
      const gone = taking.filter((p) => p.line.item.product?.deletedAt);
      if (gone.length)
        throw Errors.unprocessable(
          'PRODUCT_DELETED',
          `These items were deleted from your items: ${gone.map((p) => p.line.name).join(', ')}. Set them to 0.`,
        );
      const result = await tx.customSupplierOrder.updateMany({
        where: { id: orderId, organizationId: org.organizationId, version, status: 'placed' },
        data: { status: 'received', receivedAt: new Date(), version: { increment: 1 } },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      for (const p of plan) {
        await tx.customSupplierOrderLine.update({
          where: { id: p.line.id },
          data: { receivedPieces: p.pieces, billedPieces: p.pieces },
        });
        // Decided 2026-12-30 (owner, issue 209): what the store has no product for is on the
        // invoice and counts as owed, but never becomes stock or a product.
        const productId = stockProduct(p.line);
        if (p.pieces <= 0 || !productId) continue;
        await addStock(tx, {
          organizationId: org.organizationId,
          productId,
          locationId,
          quantity: p.pieces,
          kind: 'receive',
          actorId: user.userId,
          expiresOn: p.expiresOn,
          lotCode: p.lotCode,
          refType: 'custom_supplier_order',
          refId: orderId,
          unitCost: p.unitCost,
        });
      }
      await sellAgain(tx, this.audit, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        productIds: plan.flatMap((p) => stockProduct(p.line) ?? []),
        reason: 'stock_in',
      });
      const after = await this.load(tx, org.organizationId, orderId);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'custom_supplier_order.receive',
        entity: 'custom_supplier_order',
        entityId: orderId,
        before: { status: before.status },
        after: {
          status: 'received',
          locationId,
          lines: plan.map((p) => ({
            name: p.line.name,
            productId: stockProduct(p.line),
            pieces: p.pieces,
            unitCost: p.unitCost,
          })),
        },
      });
      return this.detail(tx, org, after);
    });
  }

  /**
   * The order as the supplier sees it on the link: the store, the pickup day and each line with
   * its photo, barcode, quantity and price. Nothing else of the store's. A wrong link answers 404.
   */
  async publicOrder(token: string) {
    const found = await this.byToken(token);
    return this.db.run(found.ctx, async (tx) =>
      this.publicView(tx, found.storeId, await this.load(tx, found.storeId, found.id)),
    );
  }

  /** The supplier's changes from the link, while the order is still placed. */
  async supplierUpdate(token: string, version: number, input: SupplierOrderInput) {
    const found = await this.byToken(token);
    return this.db.run(found.ctx, async (tx) => {
      const before = await this.load(tx, found.storeId, found.id);
      if (before.status !== 'placed')
        throw Errors.conflict('ORDER_CLOSED', 'This order can no longer be changed.');
      const byId = new Map(before.lines.map((l) => [l.id, l]));
      const unknown = (input.lines ?? []).filter((l) => !byId.has(l.id));
      if (unknown.length) throw Errors.validation({ lines: ['A line is not on this order.'] });
      const result = await tx.customSupplierOrder.updateMany({
        where: { id: found.id, organizationId: found.storeId, version },
        data: {
          ...(input.note !== undefined ? { supplierNote: input.note } : {}),
          supplierUpdatedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      for (const l of input.lines ?? []) {
        const was = byId.get(l.id)!;
        const quantity =
          l.quantity === undefined ? undefined : l.quantity === was.quantity ? null : l.quantity;
        await tx.customSupplierOrderLine.update({
          where: { id: l.id },
          data: {
            ...(quantity !== undefined ? { supplierQuantity: quantity } : {}),
            ...(l.outOfStock !== undefined ? { outOfStock: l.outOfStock } : {}),
            ...(l.price !== undefined ? { supplierPrice: l.price } : {}),
          },
        });
      }
      const after = await this.load(tx, found.storeId, found.id);
      await this.audit.record(tx, {
        organizationId: found.storeId,
        actor: SYSTEM,
        action: 'custom_supplier_order.supplier_update',
        entity: 'custom_supplier_order',
        entityId: found.id,
        before: { via: 'order_link', ...this.auditView(before) },
        after: { via: 'order_link', ...this.auditView(after) },
      });
      return this.publicView(tx, found.storeId, after);
    });
  }

  /**
   * The order a link points at. The token carries the store's id, so the order is looked up
   * inside that store with row-level security on; it is then read on behalf of the admin who
   * placed it (as catalog links are), since organizations are readable to signed-in people only.
   */
  private async byToken(token: string) {
    const storeId = catalogTokenOrg(token);
    if (!storeId) throw Errors.notFound('Order');
    const row = await this.db.run({ organizationId: storeId, userId: null }, (tx) =>
      tx.customSupplierOrder.findFirst({
        where: { organizationId: storeId, shareToken: token },
        select: { id: true, createdById: true },
      }),
    );
    if (!row) throw Errors.notFound('Order');
    return { id: row.id, storeId, ctx: { organizationId: storeId, userId: row.createdById } };
  }

  private async publicView(tx: Tx, storeId: string, o: FullOrder) {
    const store = await tx.organization.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true, phone: true, address: true },
    });
    const lines = await Promise.all(o.lines.map((l) => this.line(l)));
    return {
      store,
      supplierName: o.supplier.name,
      number: o.number,
      pickupOn: iso(o.pickupOn),
      placedAt: o.createdAt.toISOString(),
      note: o.note,
      status: o.status as 'placed' | 'cancelled' | 'received',
      supplierNote: o.supplierNote,
      supplierUpdatedAt: o.supplierUpdatedAt?.toISOString() ?? null,
      ...totals(o.lines),
      version: o.version,
      lines: lines.map((l) => ({
        id: l.id,
        name: l.name,
        barcode: l.barcode,
        imageUrl: l.imageUrl,
        unit: l.unit,
        unitsPerBox: l.unitsPerBox,
        quantity: l.quantity,
        price: l.price,
        supplierQuantity: l.supplierQuantity,
        outOfStock: l.outOfStock,
        supplierPrice: l.supplierPrice,
        finalQuantity: l.finalQuantity,
        unitPrice: l.unitPrice,
        amount: l.amount,
      })),
    };
  }

  private async detail(tx: Tx, org: OrgContext, o: FullOrder) {
    const store = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { name: true, phone: true, address: true },
    });
    const pos = await posStatus(
      tx,
      org.organizationId,
      o.lines.map((l) => stockProduct(l)),
    );
    return {
      ...this.summary(o),
      supplierPhone: o.supplier.phone,
      store,
      posName: pos.posName,
      lines: await Promise.all(o.lines.map((l) => this.line(l, pos))),
    };
  }

  private async load(tx: Tx, organizationId: string, orderId: string): Promise<FullOrder> {
    const o = await tx.customSupplierOrder.findFirst({
      where: { id: orderId, organizationId },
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

  /**
   * Lines for the chosen items, with each item's name, unit and price as they are now. The name is
   * the supplier's own when the store saved one (issue 164), so the supplier knows the item.
   * An item sold both ways goes by the box or the piece (issue 163). A line already on the order
   * keeps its unit, even when the item is no longer sold that way.
   */
  private async lineData(
    tx: Tx,
    org: OrgContext,
    supplierId: string,
    lines: { itemId: string; quantity: number; unit?: CustomUnit }[],
    before: LineRow[] = [],
  ) {
    const items = await tx.customSupplierItem.findMany({
      where: {
        organizationId: org.organizationId,
        supplierId,
        id: { in: lines.map((l) => l.itemId) },
        ...ON_LIST,
      },
      include: { product: { select: { name: true } } },
    });
    const byId = new Map(items.map((i) => [i.id, i]));
    const missing = lines.filter((l) => !byId.has(l.itemId));
    if (missing.length)
      throw Errors.validation({
        lines: [`Not on this supplier's list: ${missing.map((m) => m.itemId).join(', ')}`],
      });
    const onOrder = new Map(before.map((l) => [l.itemId, l]));
    return lines.map((l, idx) => {
      const i = byId.get(l.itemId)!;
      const was = onOrder.get(l.itemId);
      const unit = l.unit ?? (was?.unit as CustomUnit | undefined) ?? (i.unit as CustomUnit);
      const name = itemName(i);
      const sold = soldBy(i, unit) ?? (was?.unit === unit ? was : null);
      if (!sold)
        throw Errors.validation({
          lines: [
            unit === 'piece' ? `${name} is sold by the box.` : `${name} is sold by the piece.`,
          ],
        });
      return {
        organizationId: org.organizationId,
        itemId: i.id,
        productId: i.productId,
        name,
        unit: sold.unit,
        unitsPerBox: sold.unitsPerBox,
        quantity: l.quantity,
        price: sold.price,
        sortOrder: idx,
      };
    });
  }

  private auditView(
    o: { pickupOn: Date; note: string | null; status: string } & {
      lines: (PricedLine & { name: string; unit: string })[];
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
        supplierQuantity: l.supplierQuantity,
        outOfStock: l.outOfStock,
        supplierPrice: l.supplierPrice,
      })),
    };
  }
}
