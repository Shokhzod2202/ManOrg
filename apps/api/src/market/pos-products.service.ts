import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { supplierMatches } from './auto-receive';
import { allCodes, itemBarcode, itemName } from './custom-suppliers.service';
import { barcodeForms } from './gtin';
import { type PosProductsInput } from './inventory.schemas';
import { posStatus, type StockStatus } from './pos-status';

/** Where an unregistered product was seen. */
interface Seen {
  kind: 'manual_order' | 'order' | 'delivery';
  id: string;
  /** Orders to a Manual supplier are numbered. */
  number: number | null;
  supplier: { id: string; name: string };
  date: string;
}
interface Unregistered {
  name: string;
  barcode: string | null;
  status: Exclude<StockStatus, 'registered'>;
  seen: Seen[];
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Decided 2026-12-30 (owner, issue 209): a store's stock comes from its POS (UP Solution). The POS
 * sync reports which products it has; what a supplier order or delivery holds beyond those is
 * listed, so the owner can register it there first. Nothing here makes a product or writes to the
 * POS, and an entry goes away by itself once the product is registered and synced.
 */
@Injectable()
export class PosProductsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** The sync's report. Sending it again changes nothing; what is not one of the products is said. */
  report(user: AuthUser, org: OrgContext, input: PosProductsInput) {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const where = { organizationId: org.organizationId };
      const store = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { posName: true },
      });
      if (!store.posName)
        throw Errors.unprocessable(
          'NO_POS',
          'Set the name of your POS in Stock settings first (posName).',
        );
      const forms = new Map(
        input.products.flatMap((p) => (p.barcode ? [[p.barcode, barcodeForms(p.barcode)]] : [])),
      );
      const codes = await tx.productBarcode.findMany({
        where: {
          ...where,
          barcode: { in: [...new Set([...forms.values()].flat())] },
          product: { deletedAt: null },
        },
        select: { barcode: true, productId: true },
      });
      const byCode = new Map(codes.map((c) => [c.barcode, c.productId]));
      const known = new Set(
        (
          await tx.product.findMany({
            where: {
              ...where,
              deletedAt: null,
              id: { in: input.products.flatMap((p) => p.productId ?? []) },
            },
            select: { id: true },
          })
        ).map((p) => p.id),
      );
      const ids = new Set<string>();
      const unknown: string[] = [];
      for (const p of input.products) {
        // The barcode as sent wins over its other written forms.
        const id = p.productId
          ? known.has(p.productId)
            ? p.productId
            : undefined
          : (byCode.get(p.barcode!) ??
            forms
              .get(p.barcode!)!
              .map((f) => byCode.get(f))
              .find(Boolean));
        if (id) ids.add(id);
        else unknown.push(p.productId ?? p.barcode!);
      }
      const fresh = await tx.product.findMany({
        where: { ...where, id: { in: [...ids] }, posRegisteredAt: null },
        select: { id: true },
      });
      if (fresh.length) {
        await tx.product.updateMany({
          where: { ...where, id: { in: fresh.map((p) => p.id) } },
          data: { posRegisteredAt: new Date() },
        });
        await this.audit.record(tx, {
          ...where,
          actor: actorFor(user),
          action: 'product.pos_registered',
          entity: 'organization',
          entityId: org.organizationId,
          before: { posRegisteredAt: null },
          after: { pos: store.posName, products: fresh.map((p) => p.id) },
        });
      }
      return { registered: fresh.length, already: ids.size - fresh.length, unknown };
    });
  }

  /** What came or is coming from suppliers and is not registered; the newest first. */
  unregistered(user: AuthUser, org: OrgContext, days: number) {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const store = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { timezone: true },
      });
      const from = new Date(`${localDate(store.timezone)}T00:00:00Z`);
      from.setUTCDate(from.getUTCDate() - days);
      const bought = [
        ...(await this.fromManual(tx, org, from)),
        ...(await this.fromConnected(tx, org, from)),
      ];
      const pos = await posStatus(
        tx,
        org.organizationId,
        bought.map((b) => b.productId),
      );
      const items = new Map<string, Unregistered>();
      for (const b of bought) {
        const status = pos.of(b.productId);
        if (status === 'registered') continue;
        const at = items.get(b.key) ?? { name: b.name, barcode: b.barcode, status, seen: [] };
        at.seen.push(b.seen);
        items.set(b.key, at);
      }
      const newest = (i: Unregistered) => i.seen.reduce((m, s) => (s.date > m ? s.date : m), '');
      return {
        posName: pos.posName,
        days,
        items: [...items.values()]
          .map((i) => ({ ...i, seen: i.seen.sort((a, b) => b.date.localeCompare(a.date)) }))
          .sort((a, b) => newest(b).localeCompare(newest(a)) || a.name.localeCompare(b.name)),
      };
    });
  }

  private assertStore(org: OrgContext) {
    if (org.organizationType !== 'contractor') throw Errors.forbidden('Only a store has this.');
  }

  private async fromManual(tx: Tx, org: OrgContext, from: Date) {
    const lines = await tx.customSupplierOrderLine.findMany({
      where: {
        organizationId: org.organizationId,
        order: { status: { not: 'cancelled' }, pickupOn: { gte: from } },
      },
      select: {
        name: true,
        item: {
          select: {
            id: true,
            productId: true,
            supplierName: true,
            barcodes: true,
            product: {
              select: { name: true, barcodes: { select: { barcode: true, unitsPerScan: true } } },
            },
          },
        },
        order: {
          select: {
            id: true,
            number: true,
            pickupOn: true,
            supplier: { select: { id: true, name: true } },
          },
        },
      },
    });
    return lines.map((l) => {
      const barcode = itemBarcode(allCodes(l.item));
      return {
        key: barcode ?? l.item.id,
        name: itemName(l.item) || l.name,
        barcode,
        productId: l.item.productId,
        seen: {
          kind: 'manual_order',
          id: l.order.id,
          number: l.order.number,
          supplier: l.order.supplier,
          date: day(l.order.pickupOn),
        } satisfies Seen,
      };
    });
  }

  /** Orders placed and deliveries completed by the store's connected suppliers. */
  private async fromConnected(tx: Tx, org: OrgContext, from: Date) {
    const where = { contractorOrgId: org.organizationId, deliveryDate: { gte: from } };
    const bakery = { select: { id: true, name: true } };
    const deliveries = await tx.delivery.findMany({
      where: { ...where, status: { not: 'draft' } },
      select: { id: true, deliveryDate: true, bakery, lines: true },
    });
    const orders = await tx.order.findMany({
      where: { ...where, status: 'placed' },
      select: { id: true, deliveryDate: true, bakery, lines: true },
    });
    const bought = [
      ...deliveries.map((d) => ({
        ...d,
        kind: 'delivery' as const,
        lines: d.lines.filter((l) => l.deliveredQuantity > 0),
      })),
      ...orders.map((o) => ({ ...o, kind: 'order' as const })),
    ];
    const out = [];
    for (const supplierId of new Set(bought.map((b) => b.bakery.id))) {
      const theirs = bought.filter((b) => b.bakery.id === supplierId);
      const found = await supplierMatches(tx, org.organizationId, supplierId, [
        ...new Set(theirs.flatMap((b) => b.lines.map((l) => l.productId))),
      ]);
      for (const b of theirs)
        for (const l of b.lines) {
          const f = found.get(l.productId);
          const barcode = itemBarcode(f?.supplier.barcodes ?? []);
          out.push({
            key: barcode ?? l.productId,
            name: l.productName,
            barcode,
            productId: f?.match?.id ?? null,
            seen: {
              kind: b.kind,
              id: b.id,
              number: null,
              supplier: b.bakery,
              date: day(b.deliveryDate),
            } satisfies Seen,
          });
        }
    }
    return out;
  }
}
