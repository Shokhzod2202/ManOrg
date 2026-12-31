import { Injectable } from '@nestjs/common';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, switchUser, type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { localDate } from '../common/time';
import { type CustomUnit, pricePerPiece } from './custom-item-units';
import { barcodeForms } from './gtin';
import { amountFor, chooseSource, type Source, type Why } from './order-suggestions';
import { localNow } from './order-terms';
import { orderUnit } from './sell-unit';
import { StockStatusService } from './stock-status.service';
import { priceForTier, tierForBuyer } from './tier-pricing';

/** Orders this old still say where the store buys an item. */
const LAST_ORDER_DAYS = 90;
/** An order this many days past its day was not delivered; it is no longer on its way. */
const OPEN_DAYS_BACK = 7;
const DONE_STATES = ['completed', 'confirmed', 'change_requested'] as const;
/** How many items a low-stock notice names. */
const NAMED = 3;
/** A notice comes between these hours in the store, and an item is told again after a week. */
const NOTICE_HOURS = [8, 20] as const;
const TOLD_DAYS = 7;
const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';

type Needed = { productId: string; name: string; onHand: number; suggest: number };
type Waiting = { productId: string; quantity: number; unit?: CustomUnit };

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-low-stock-orders.md): the next orders, prepared
 * from the To order list, and the notice when items start to run out. Reading only: nothing goes
 * on the truck or to a supplier until a person puts it there.
 */
@Injectable()
export class OrderSuggestionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly status: StockStatusService,
    private readonly notifications: NotificationsService,
  ) {}

  suggested(user: AuthUser, org: OrgContext, cover: number) {
    if (org.organizationType !== 'contractor') throw Errors.forbidden();
    const storeId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const { items } = await this.status.read(tx, storeId, false, { cover, only: 'to_order' });
      const { sources, coming } = await this.sourcesOf(tx, storeId, user.userId, items);
      const suppliers = new Map<
        string,
        {
          supplier: Source['supplier'];
          lines: {
            productId: string;
            name: string;
            storeProductId: string;
            storeName: string;
            onHand: number;
            need: number;
            quantity: number;
            unit: CustomUnit | null;
            step: number;
            unitsPerBox: number;
            unitPrice: number | null;
            why: Why;
          }[];
        }
      >();
      const noSupplier: { productId: string; name: string; need: number }[] = [];
      let onTheWay = 0;
      for (const i of items) {
        const need = i.suggest - (coming.get(i.productId) ?? 0);
        if (need <= 0) {
          onTheWay += 1;
          continue;
        }
        const pick = chooseSource(sources.get(i.productId) ?? []);
        if (!pick) {
          noSupplier.push({ productId: i.productId, name: i.name, need });
          continue;
        }
        const s = pick.source;
        const group = suppliers.get(s.supplier.id) ?? { supplier: s.supplier, lines: [] };
        group.lines.push({
          productId: s.itemId,
          name: s.name,
          storeProductId: i.productId,
          storeName: i.name,
          onHand: i.onHand,
          need,
          quantity: amountFor(need, s),
          unit: s.unit,
          step: s.unit === 'box' ? 1 : s.step,
          unitsPerBox: s.step,
          unitPrice: s.unitPrice,
          why: pick.why,
        });
        suppliers.set(s.supplier.id, group);
      }
      return {
        cover,
        suppliers: [...suppliers.values()].sort((a, b) => b.lines.length - a.lines.length),
        noSupplier,
        onTheWay,
      };
    });
  }

  /**
   * Every supplier that sells each needed item (a shared barcode, a match the store chose, or an
   * item on a Manual supplier's list), and how many pieces of it are coming or on this person's
   * truck already.
   */
  private async sourcesOf(tx: Tx, storeId: string, userId: string, needed: Needed[]) {
    const sources = new Map<string, Source[]>();
    const coming = new Map<string, number>();
    if (!needed.length) return { sources, coming };
    const add = (id: string, n: number) => coming.set(id, (coming.get(id) ?? 0) + n);
    const offer = (id: string, s: Source) => sources.set(id, [...(sources.get(id) ?? []), s]);
    const ids = needed.map((n) => n.productId);
    const now = new Date();
    const back = (days: number) => new Date(now.getTime() - days * 86_400_000);

    const drafts = await tx.orderDraft.findMany({
      where: { organizationId: storeId, userId, closedAt: null },
      select: { supplierOrgId: true, lines: true },
    });
    const truckOf = (supplierId: string) =>
      (drafts.find((d) => d.supplierOrgId === supplierId)?.lines ?? []) as unknown as Waiting[];

    const barcodes = await tx.productBarcode.findMany({
      where: { organizationId: storeId, productId: { in: ids } },
      select: { productId: true, barcode: true },
    });
    const byCode = new Map<string, string>();
    for (const b of barcodes) for (const f of barcodeForms(b.barcode)) byCode.set(f, b.productId);
    const maps = await tx.supplierProductMap.findMany({
      where: { organizationId: storeId },
      select: { supplierProductId: true, productId: true },
    });
    // What the store matched by hand wins over a shared barcode.
    const matched = new Map(maps.map((m) => [m.supplierProductId, m.productId]));
    const wanted = new Set(ids);
    const links = await tx.contractorLink.findMany({
      where: { contractorOrgId: storeId, status: 'approved' },
      orderBy: { createdAt: 'asc' },
      select: { bakery: { select: { id: true, name: true } } },
    });
    const orders = await tx.order.findMany({
      where: {
        contractorOrgId: storeId,
        status: 'placed',
        placedAt: { gte: back(LAST_ORDER_DAYS) },
      },
      orderBy: { placedAt: 'asc' },
      select: {
        organizationId: true,
        deliveryDate: true,
        placedAt: true,
        lines: { select: { productId: true, quantity: true } },
      },
    });
    const codes = [...byCode.keys()];
    const chosen = maps.filter((m) => wanted.has(m.productId)).map((m) => m.supplierProductId);
    for (const { bakery: supplier } of links) {
      await switchOrganization(tx, supplier.id);
      const rows = await tx.product.findMany({
        where: {
          organizationId: supplier.id,
          deletedAt: null,
          hidden: false,
          OR: [{ barcodes: { some: { barcode: { in: codes } } } }, { id: { in: chosen } }],
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: {
          id: true,
          name: true,
          sellUnit: true,
          caseQuantity: true,
          available: true,
          barcodes: { select: { barcode: true } },
          prices: {
            orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
            take: 1,
            select: { unitPrice: true },
          },
        },
      });
      const mine = rows.flatMap((p) => {
        const own =
          matched.get(p.id) ??
          p.barcodes
            .flatMap((b) => barcodeForms(b.barcode))
            .map((c) => byCode.get(c))
            .find(Boolean);
        return own && wanted.has(own) ? [{ p, own }] : [];
      });
      if (!mine.length) continue;
      const theirs = orders.filter((o) => o.organizationId === supplier.id);
      const done = await tx.delivery.findMany({
        where: {
          organizationId: supplier.id,
          contractorOrgId: storeId,
          status: { in: [...DONE_STATES] },
          deliveryDate: { gte: back(OPEN_DAYS_BACK) },
        },
        select: { deliveryDate: true },
      });
      const delivered = new Set(done.map((d) => d.deliveryDate.getTime()));
      const open = theirs.filter(
        (o) => o.deliveryDate >= back(OPEN_DAYS_BACK) && !delivered.has(o.deliveryDate.getTime()),
      );
      const tier = await tierForBuyer(tx, supplier.id, storeId);
      for (const { p, own } of mine) {
        const of = (lines: Waiting[]) =>
          lines.filter((l) => l.productId === p.id).reduce((n, l) => n + l.quantity, 0);
        add(own, of(truckOf(supplier.id)) + open.reduce((n, o) => n + of(o.lines), 0));
        if (!p.available) continue;
        const price = await priceForTier(tx, tier, p.id, p.prices[0]?.unitPrice ?? null, now);
        const last = theirs.filter((o) => o.lines.some((l) => l.productId === p.id)).at(-1);
        offer(own, {
          supplier: { id: supplier.id, name: supplier.name, manual: false },
          itemId: p.id,
          name: p.name,
          step: orderUnit(p.caseQuantity, p.sellUnit) === 'box' ? p.caseQuantity! : 1,
          unit: null,
          unitPrice: price,
          pricePerPiece: price,
          lastOrdered: last?.placedAt ?? null,
        });
      }
    }
    await switchOrganization(tx, storeId);
    await this.manualSources(tx, storeId, ids, { offer, add, truckOf, back });
    return { sources, coming };
  }

  private async manualSources(
    tx: Tx,
    storeId: string,
    ids: string[],
    to: {
      offer: (id: string, s: Source) => void;
      add: (id: string, n: number) => void;
      truckOf: (supplierId: string) => Waiting[];
      back: (days: number) => Date;
    },
  ) {
    // Other stores' public Manual suppliers are readable, so every query names the store.
    const rows = await tx.customSupplierItem.findMany({
      where: {
        organizationId: storeId,
        productId: { in: ids },
        archivedAt: null,
        supplier: { organizationId: storeId, archivedAt: null, mergedIntoOrgId: null },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        productId: true,
        unit: true,
        unitsPerBox: true,
        price: true,
        piecePrice: true,
        alsoByPiece: true,
        product: { select: { name: true } },
        supplier: { select: { id: true, name: true } },
      },
    });
    if (!rows.length) return;
    const lines = await tx.customSupplierOrderLine.findMany({
      where: {
        organizationId: storeId,
        itemId: { in: rows.map((r) => r.id) },
        order: { status: { not: 'cancelled' }, createdAt: { gte: to.back(LAST_ORDER_DAYS) } },
      },
      orderBy: { order: { createdAt: 'asc' } },
      select: {
        itemId: true,
        unit: true,
        unitsPerBox: true,
        quantity: true,
        supplierQuantity: true,
        outOfStock: true,
        order: { select: { createdAt: true, status: true, pickupOn: true } },
      },
    });
    for (const r of rows) {
      // Only items linked to a product of the store: the query asked for these products.
      if (!r.productId || !r.product) continue;
      const unit = r.unit as CustomUnit;
      const mine = lines.filter((l) => l.itemId === r.id);
      const open = mine.filter(
        (l) =>
          l.order.status === 'placed' &&
          !l.outOfStock &&
          l.order.pickupOn >= to.back(OPEN_DAYS_BACK),
      );
      const pieces = (n: number, by: string, box: number) => (by === 'box' ? n * box : n);
      const truck = to.truckOf(r.supplier.id).find((l) => l.productId === r.id);
      to.add(
        r.productId,
        (truck ? pieces(truck.quantity, truck.unit ?? unit, r.unitsPerBox) : 0) +
          open.reduce(
            (n, l) => n + pieces(l.supplierQuantity ?? l.quantity, l.unit, l.unitsPerBox),
            0,
          ),
      );
      to.offer(r.productId, {
        supplier: { id: r.supplier.id, name: r.supplier.name, manual: true },
        itemId: r.id,
        name: r.product.name,
        step: unit === 'box' ? r.unitsPerBox : 1,
        unit,
        unitPrice: r.price,
        pricePerPiece: pricePerPiece(r),
        lastOrdered: mine.at(-1)?.order.createdAt ?? null,
      });
    }
  }

  /**
   * One notice a day at most, by day, and only when something new started to run out: the items are
   * compared with those of the last notice, so a store that has seen the list is not told again
   * within a week.
   */
  async sendLowStock(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: 'contractor' },
        select: { id: true, timezone: true },
      }),
    );
    let sent = 0;
    for (const o of orgs) {
      const hour = Number(localNow(o.timezone, now).now.slice(0, 2));
      if (hour < NOTICE_HOURS[0] || hour >= NOTICE_HOURS[1]) continue;
      sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const people = await this.notifications.adminsAndManagers(tx, o.id);
        if (!people.length) return 0;
        // The job runs as no user; the organization and a notice are readable only by a person.
        await switchUser(tx, people[0]!);
        const { items, summary } = await this.status.read(tx, o.id, false, {
          cover: 14,
          only: 'to_order',
        });
        // A store that only records sales has every item at 0: nothing to tell.
        if (!items.length || summary.neverStocked) return 0;
        const last = await tx.notification.findFirst({
          where: { organizationId: o.id, userId: people[0], type: 'stock.low' },
          orderBy: { createdAt: 'desc' },
          select: { payload: true, dedupeKey: true, createdAt: true },
        });
        await switchUser(tx, '');
        const dedupeKey = `low-stock:${o.id}:${localDate(o.timezone, now)}`;
        if (last?.dedupeKey === dedupeKey) return 0;
        const recent = last && now.getTime() - last.createdAt.getTime() < TOLD_DAYS * 86_400_000;
        const told = new Set(recent ? ((last.payload as { ids?: string[] }).ids ?? []) : []);
        const fresh = items.filter((i) => !told.has(i.productId));
        if (!fresh.length) return 0;
        await this.notifications.notify(tx, {
          organizationId: o.id,
          userIds: people,
          type: 'stock.low',
          payload: {
            n: items.length,
            items: fresh
              .slice(0, NAMED)
              .map((i) => i.name)
              .join(', '),
            ids: items.map((i) => i.productId),
          },
          dedupeKey,
        });
        return 1;
      });
    }
    return sent;
  }
}
