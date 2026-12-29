import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { type CustomSupplierAccess } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { CatalogService } from './catalog.service';
import { createMarketProductSchema } from './catalog.schemas';
import { CustomSupplierOrdersService } from './custom-supplier-orders.service';
import { CustomSuppliersService } from './custom-suppliers.service';
import { type ItemMatch, type ListItem, matchItems, type OwnProduct } from './item-match';
import { type UpdateSharedItemInput } from './supplier-access.schemas';

const OPEN = ['offered', 'active'];
/** Past orders a supplier sees on a shared list, newest first. */
const SHOWN_ORDERS = 100;

/** An item as the matching sees it: the name the supplier uses, and its product's barcodes. */
const listItem = (i: SharedItemRow): ListItem => ({
  id: i.id,
  name: i.supplierName ?? i.product.name,
  barcodes: i.product.barcodes.map((b) => ({ barcode: b.barcode, unitsPerScan: b.unitsPerScan })),
});
type SharedItemRow = Awaited<ReturnType<CustomSuppliersService['itemRows']>>[number];

/**
 * Decided 2026-12-29 (owner, issue 167): "Connecting the manual suppliers should be just giving
 * access to the real supplier so that the supplier will maintain them from that time on." The page,
 * its items and every order stay the store's own rows; an access row lets one distributor read
 * them and, once it accepts, change its items. Nothing moves, nothing is archived.
 *
 * The supplier sees the items, their prices and the orders. The store's private note, its files and
 * business details, payments, what it owes, tax invoices and reminders are never read here.
 * Either side can end it: the page stays with the store as it is that day.
 */
@Injectable()
export class SupplierAccessService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly suppliers: CustomSuppliersService,
    private readonly orders: CustomSupplierOrdersService,
    private readonly catalog: CatalogService,
  ) {}

  // ------------------------------------------------------------------ the store

  /** Who looks after this supplier's page now, or was asked to; null when nobody. */
  current(user: AuthUser, org: OrgContext, customSupplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.own(tx, org, customSupplierId);
      const a = await tx.customSupplierAccess.findFirst({
        where: { organizationId: org.organizationId, customSupplierId, status: { in: OPEN } },
      });
      return { access: a && (await this.forStore(tx, a)) };
    });
  }

  /**
   * Offers access to a distributor. A supplier moved over the old way ("Joined Haydar Store?")
   * is brought back first, with everything it had.
   */
  offer(user: AuthUser, org: OrgContext, customSupplierId: string, supplierOrgId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await this.own(tx, org, customSupplierId);
      if (s.archivedAt && !s.mergedIntoOrgId)
        throw Errors.conflict('SUPPLIER_ARCHIVED', 'Bring this supplier back first.');
      const to = await tx.organization.findFirst({
        where: { id: supplierOrgId, type: 'distributor' },
        select: { directoryListed: true },
      });
      // Only an account the store can already find: its own supplier, or one in the directory.
      const linked = await tx.contractorLink.findFirst({
        where: {
          contractorOrgId: org.organizationId,
          organizationId: supplierOrgId,
          status: { in: ['pending', 'approved'] },
        },
        select: { id: true },
      });
      const known = linked || to?.directoryListed || s.mergedIntoOrgId === supplierOrgId;
      if (!to || !known) throw Errors.notFound('Supplier account');
      const open = await tx.customSupplierAccess.findFirst({
        where: { organizationId: org.organizationId, customSupplierId, status: { in: OPEN } },
        select: { id: true },
      });
      if (open)
        throw Errors.conflict('ACCESS_OPEN', 'Someone already has access. Take it back first.');
      if (s.mergedIntoOrgId) await this.suppliers.bringBack(tx, user, org, customSupplierId);
      const a = await tx.customSupplierAccess.create({
        data: {
          organizationId: org.organizationId,
          customSupplierId,
          supplierOrgId,
          offeredById: user.userId,
        },
      });
      await this.record(tx, user, a, 'offer', null);
      const store = await this.name(tx, org.organizationId);
      await this.tellSupplier(tx, a, 'supplier.access_offered', { storeName: store });
      return { access: await this.forStore(tx, a) };
    });
  }

  endByStore(user: AuthUser, org: OrgContext, customSupplierId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.own(tx, org, customSupplierId);
      const a = await tx.customSupplierAccess.findFirst({
        where: { organizationId: org.organizationId, customSupplierId, status: { in: OPEN } },
      });
      if (!a) throw Errors.notFound('Access');
      await this.end(tx, user, org, a);
      const store = await this.name(tx, org.organizationId);
      await this.tellSupplier(tx, a, 'supplier.access_ended', { storeName: store });
      return { access: null };
    });
  }

  // ------------------------------------------------------------------ the supplier

  /** Lists offered to or looked after by this distributor; offers first. */
  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.customSupplierAccess.findMany({
        where: { supplierOrgId: org.organizationId, status: { in: OPEN } },
        orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
      });
      const items = [];
      for (const a of rows) items.push(await this.inStore(tx, org, a, () => this.head(tx, a)));
      return { items };
    });
  }

  async get(user: AuthUser, org: OrgContext, id: string) {
    const r = await this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.shared(tx, org, id);
      const page = await this.inStore(tx, org, a, async (store) => ({
        head: await this.head(tx, a),
        items: await this.suppliers.itemRows(tx, store, a.customSupplierId),
        orders: await this.orders.listIn(tx, store, a.customSupplierId, SHOWN_ORDERS),
      }));
      return { ...page, matches: await this.matches(tx, org, page.items.map(listItem)) };
    });
    const own = (p: OwnProduct | null) => p && { id: p.id, name: p.name, price: p.price };
    const match = (itemId: string) => {
      const m = r.matches.get(itemId);
      return {
        product: own(m?.product ?? null),
        linkedBy: m?.linkedBy ?? null,
        suggestion: own(m?.suggestion ?? null),
      };
    };
    // Picture links ask the file storage: not while a transaction is open (issue 165).
    const items = await Promise.all(r.items.map((i) => this.suppliers.showItem(i)));
    return {
      ...r.head,
      items: items.map((i) => ({
        id: i.id,
        name: i.supplierName ?? i.name,
        barcode: i.barcode,
        imageUrl: i.imageUrl,
        thumbnailUrl: i.thumbnailUrl,
        unit: i.unit,
        unitsPerBox: i.unitsPerBox,
        price: i.price,
        piecePrice: i.piecePrice,
        pricePerPiece: i.pricePerPiece,
        alsoByPiece: i.alsoByPiece,
        archived: i.archived,
        version: i.version,
        ...match(i.id),
      })),
      // The store's own numbers (what it owes, what it took in) are left out.
      orders: r.orders.map((o) => ({
        id: o.id,
        number: o.number,
        pickupOn: o.pickupOn,
        placedAt: o.placedAt,
        status: o.status,
        lineCount: o.lineCount,
        total: o.total,
        sharePath: o.sharePath,
      })),
    };
  }

  decide(user: AuthUser, org: OrgContext, id: string, accept: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.shared(tx, org, id);
      const r = await tx.customSupplierAccess.updateMany({
        where: { id, status: 'offered' },
        data: {
          status: accept ? 'active' : 'declined',
          decidedById: user.userId,
          decidedAt: new Date(),
        },
      });
      if (r.count !== 1)
        throw Errors.conflict('ALREADY_DECIDED', 'This was already answered. Refresh the page.');
      const supplierName = await this.name(tx, org.organizationId);
      return this.inStore(tx, org, a, async () => {
        const after = { ...a, status: accept ? 'active' : 'declined' };
        await this.record(tx, user, after, accept ? 'accept' : 'decline', a);
        await this.tellStore(tx, a, 'supplier.access_decided', {
          supplierName,
          accepted: accept ? 1 : 0,
        });
        return accept ? this.head(tx, after) : { id, status: 'declined' };
      });
    });
  }

  endBySupplier(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.shared(tx, org, id);
      if (a.status !== 'active')
        throw Errors.conflict('NOT_ACTIVE', 'Accept or decline this list first.');
      const supplierName = await this.name(tx, org.organizationId);
      await this.inStore(tx, org, a, async () => {
        await this.end(tx, user, org, a);
        await this.tellStore(tx, a, 'supplier.access_ended', { supplierName });
      });
      return { id, status: 'ended' };
    });
  }

  /**
   * The supplier changes an item of the list it looks after. A new price counts at once and the
   * store is told the old and the new one; orders already placed keep their price.
   */
  async updateItem(
    user: AuthUser,
    org: OrgContext,
    id: string,
    itemId: string,
    version: number,
    input: UpdateSharedItemInput,
  ) {
    const after = await this.db.run(dbContext(user, org), async (tx) => {
      const a = await this.shared(tx, org, id);
      if (a.status !== 'active') throw Errors.conflict('NOT_ACTIVE', 'Accept this list first.');
      const supplierName = await this.name(tx, org.organizationId);
      return this.inStore(tx, org, a, async (store) => {
        const { before, after } = await this.suppliers.changeItem(
          tx,
          user,
          store,
          a.customSupplierId,
          itemId,
          version,
          input,
          { by: supplierName },
        );
        if (before.price !== after.price || before.piecePrice !== after.piecePrice) {
          const boxed = before.price !== after.price;
          await this.tellStore(tx, a, 'supplier.price_changed', {
            supplierName,
            item: after.supplierName ?? after.product.name,
            from: boxed ? before.price : before.piecePrice,
            to: boxed ? after.price : after.piecePrice,
          });
        }
        return after;
      });
    });
    const i = await this.suppliers.showItem(after);
    return { id: i.id, name: i.supplierName ?? i.name, price: i.price, version: i.version };
  }

  /**
   * Says which of the supplier's own products an item is, or (null) that the barcode or the guess
   * is wrong. The supplier's own note: the store's page does not change.
   */
  linkItem(user: AuthUser, org: OrgContext, id: string, itemId: string, productId: string | null) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.sharedItem(tx, org, id, itemId);
      if (productId) {
        const p = await tx.product.findFirst({
          where: { id: productId, organizationId: org.organizationId, deletedAt: null },
          select: { id: true },
        });
        if (!p) throw Errors.notFound('Product');
      }
      await this.saveLink(tx, user, org, itemId, productId);
      return { itemId, productId };
    });
  }

  /**
   * Adds an item the supplier does not have yet to its own products, with the name, barcode and
   * box size of the list. Hidden and without a price: the price agreed with this store is not
   * shown to others by accident.
   */
  addAsNew(user: AuthUser, org: OrgContext, id: string, itemId: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const { item, row } = await this.sharedItem(tx, org, id, itemId);
      const now = (await this.matches(tx, org, [item])).get(itemId);
      if (now?.product)
        throw Errors.conflict('ALREADY_LINKED', 'This item is already one of your products.');
      const input = createMarketProductSchema.safeParse({
        name: item.name,
        barcodes: item.barcodes,
        caseQuantity: row.unit === 'box' && row.unitsPerBox > 1 ? row.unitsPerBox : null,
        hidden: true,
      });
      if (!input.success)
        throw Errors.validation({ item: ['Add this one from your Products page.'] });
      const product = await this.catalog.createIn(tx, user, org, input.data);
      await this.saveLink(tx, user, org, itemId, product.id);
      return { itemId, productId: product.id };
    });
  }

  // ------------------------------------------------------------------ shared pieces

  /** An item of a list this supplier looks after. */
  private async sharedItem(tx: Tx, org: OrgContext, id: string, itemId: string) {
    const a = await this.shared(tx, org, id);
    if (a.status !== 'active') throw Errors.conflict('NOT_ACTIVE', 'Accept this list first.');
    const rows = await this.inStore(tx, org, a, (store) =>
      this.suppliers.itemRows(tx, store, a.customSupplierId, itemId),
    );
    const row = rows[0];
    if (!row) throw Errors.notFound('Item');
    return { row, item: listItem(row) };
  }

  /** Runs in the supplier's organization. */
  private async matches(
    tx: Tx,
    org: OrgContext,
    items: ListItem[],
  ): Promise<Map<string, ItemMatch>> {
    const where = { organizationId: org.organizationId };
    const products = await tx.product.findMany({
      where: { ...where, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        barcodes: { select: { barcode: true, unitsPerScan: true } },
        prices: {
          orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
          take: 1,
          select: { unitPrice: true },
        },
      },
    });
    const said = await tx.sharedItemLink.findMany({
      where: { ...where, customSupplierItemId: { in: items.map((i) => i.id) } },
      select: { customSupplierItemId: true, productId: true },
    });
    return matchItems(
      items,
      products.map(({ prices, ...p }) => ({ ...p, price: prices[0]?.unitPrice ?? null })),
      new Map(said.map((s) => [s.customSupplierItemId, s.productId])),
    );
  }

  private async saveLink(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    itemId: string,
    productId: string | null,
  ) {
    const key = { organizationId: org.organizationId, customSupplierItemId: itemId };
    const before = await tx.sharedItemLink.findUnique({
      where: { organizationId_customSupplierItemId: key },
    });
    const after = await tx.sharedItemLink.upsert({
      where: { organizationId_customSupplierItemId: key },
      create: { ...key, productId, createdById: user.userId },
      update: { productId, createdById: user.userId },
    });
    await this.audit.record(tx, {
      organizationId: org.organizationId,
      actor: actorFor(user),
      action: 'shared_item.link',
      entity: 'shared_item_link',
      entityId: after.id,
      before: before && { productId: before.productId },
      after: { itemId, productId },
    });
  }

  /** An open access row of this supplier; anything else, another supplier's too, is not found. */
  private async shared(tx: Tx, org: OrgContext, id: string): Promise<CustomSupplierAccess> {
    const a = await tx.customSupplierAccess.findFirst({
      where: { id, supplierOrgId: org.organizationId, status: { in: OPEN } },
    });
    if (!a) throw Errors.notFound('Shared list');
    return a;
  }

  /** Works inside the store's organization, after the access row was checked, then comes back. */
  private async inStore<T>(
    tx: Tx,
    org: OrgContext,
    a: CustomSupplierAccess,
    work: (store: OrgContext) => Promise<T>,
  ): Promise<T> {
    await switchOrganization(tx, a.organizationId);
    const result = await work({
      ...org,
      organizationId: a.organizationId,
      organizationType: 'contractor',
    });
    await switchOrganization(tx, org.organizationId);
    return result;
  }

  /** The list's own line: whose it is, what the store calls it, and how much waits. */
  private async head(tx: Tx, a: CustomSupplierAccess) {
    const where = { organizationId: a.organizationId, supplierId: a.customSupplierId };
    const s = await tx.customSupplier.findUniqueOrThrow({
      where: { id: a.customSupplierId },
      select: { name: true, archivedAt: true },
    });
    return {
      id: a.id,
      status: a.status as 'offered' | 'active',
      store: { id: a.organizationId, name: await this.name(tx, a.organizationId) },
      supplierName: s.name,
      archived: s.archivedAt !== null,
      itemCount: await tx.customSupplierItem.count({ where: { ...where, archivedAt: null } }),
      openOrders: await tx.customSupplierOrder.count({ where: { ...where, status: 'placed' } }),
      offeredAt: a.createdAt.toISOString(),
    };
  }

  private async forStore(tx: Tx, a: CustomSupplierAccess) {
    return {
      id: a.id,
      status: a.status as 'offered' | 'active',
      organization: { id: a.supplierOrgId, name: await this.name(tx, a.supplierOrgId) },
      offeredAt: a.createdAt.toISOString(),
      acceptedAt: a.status === 'active' ? (a.decidedAt?.toISOString() ?? null) : null,
    };
  }

  private async end(tx: Tx, user: AuthUser, org: OrgContext, a: CustomSupplierAccess) {
    const r = await tx.customSupplierAccess.updateMany({
      where: { id: a.id, status: { in: OPEN } },
      data: {
        status: 'ended',
        endedById: user.userId,
        endedByOrgId: org.organizationId,
        endedAt: new Date(),
      },
    });
    if (r.count !== 1) throw Errors.conflict('NOT_ACTIVE', 'This access already ended.');
    await this.record(tx, user, { ...a, status: 'ended' }, 'end', a);
  }

  /** Written in the store's organization, whose page it is. */
  private async record(
    tx: Tx,
    user: AuthUser,
    a: CustomSupplierAccess,
    what: 'offer' | 'accept' | 'decline' | 'end',
    before: CustomSupplierAccess | null,
  ) {
    await this.audit.record(tx, {
      organizationId: a.organizationId,
      actor: actorFor(user),
      action: `custom_supplier_access.${what}`,
      entity: 'custom_supplier_access',
      entityId: a.id,
      before: before && { status: before.status },
      after: {
        status: a.status,
        customSupplierId: a.customSupplierId,
        supplierOrgId: a.supplierOrgId,
      },
    });
  }

  private async tellSupplier(
    tx: Tx,
    a: CustomSupplierAccess,
    type: 'supplier.access_offered' | 'supplier.access_ended',
    payload: Record<string, string>,
  ) {
    await switchOrganization(tx, a.supplierOrgId);
    await this.notifications.notify(tx, {
      organizationId: a.supplierOrgId,
      userIds: await this.notifications.admins(tx, a.supplierOrgId),
      type,
      payload: { ...payload, accessId: a.id },
    });
    await switchOrganization(tx, a.organizationId);
  }

  /** Called inside the store's organization. Managers look after items too, so they are told. */
  private async tellStore(
    tx: Tx,
    a: CustomSupplierAccess,
    type: 'supplier.access_decided' | 'supplier.access_ended' | 'supplier.price_changed',
    payload: Record<string, string | number | null>,
  ) {
    await this.notifications.notify(tx, {
      organizationId: a.organizationId,
      userIds: await this.notifications.adminsAndManagers(tx, a.organizationId),
      type,
      payload: { ...payload, customSupplierId: a.customSupplierId },
    });
  }

  private async name(tx: Tx, id: string): Promise<string> {
    const o = await tx.organization.findUnique({ where: { id }, select: { name: true } });
    return o?.name ?? '';
  }

  private async own(tx: Tx, org: OrgContext, id: string) {
    const s = await tx.customSupplier.findFirst({
      where: { id, organizationId: org.organizationId },
      select: { id: true, archivedAt: true, mergedIntoOrgId: true },
    });
    if (!s) throw Errors.notFound('Supplier');
    return s;
  }
}
