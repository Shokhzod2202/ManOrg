import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import {
  type AdjustInput,
  type CountInput,
  type ExpiringQuery,
  type MovementsQuery,
  type ReceiveDeliveryInput,
  type ReceiveInput,
  type StockOutInput,
  type StockQuery,
} from './inventory.schemas';
import { addStock, defaultLocation, resolveLocation, takeStock } from './stock-ledger';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const iso = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/**
 * Store platform M3 (docs/STORE-PLATFORM.md section 6): stock on hand by lot and expiry,
 * receiving (by hand or from a supplier's delivery), sales and write-offs, counts, admin
 * corrections, the movement history, expiry alerts and their settings.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private async assertProducts(tx: Tx, org: OrgContext, ids: string[]) {
    const unique = [...new Set(ids)];
    const found = await tx.product.count({
      where: { organizationId: org.organizationId, id: { in: unique }, deletedAt: null },
    });
    if (found !== unique.length) throw Errors.validation({ lines: ['Unknown product.'] });
  }

  stock(user: AuthUser, org: OrgContext, q: StockQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const today = localDate(
        (await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } })).timezone,
      );
      const products = await tx.product.findMany({
        where: {
          organizationId: org.organizationId,
          deletedAt: null,
          ...(q.q
            ? {
                OR: [
                  { name: { contains: q.q, mode: 'insensitive' as const } },
                  { productCode: { contains: q.q, mode: 'insensitive' as const } },
                  { barcodes: { some: { barcode: q.q } } },
                ],
              }
            : {}),
        },
        orderBy: [{ name: 'asc' }],
        select: {
          id: true,
          name: true,
          productCode: true,
          stockLots: {
            where: {
              quantity: { not: 0 },
              ...(q.location_id ? { locationId: q.location_id } : {}),
            },
            orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }],
            select: {
              id: true,
              quantity: true,
              expiresOn: true,
              lotCode: true,
              location: { select: { id: true, name: true } },
            },
          },
        },
      });
      return {
        items: products.map((p) => {
          const onHand = p.stockLots.reduce((s, l) => s + l.quantity, 0);
          const dated = p.stockLots.filter((l) => l.expiresOn && l.quantity > 0);
          return {
            productId: p.id,
            name: p.name,
            productCode: p.productCode,
            onHand,
            nearestExpiry: iso(dated[0]?.expiresOn ?? null),
            expired: dated.some((l) => iso(l.expiresOn)! < today),
            lots: p.stockLots.map((l) => ({
              id: l.id,
              quantity: l.quantity,
              expiresOn: iso(l.expiresOn),
              lotCode: l.lotCode,
              location: l.location,
            })),
          };
        }),
        nextCursor: null,
      };
    });
  }

  // ---------------------------------------------------------------- locations

  locations(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await defaultLocation(tx, org.organizationId);
      const rows = await tx.stockLocation.findMany({
        where: { organizationId: org.organizationId },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });
      return {
        items: rows.map((l) => ({
          id: l.id,
          name: l.name,
          isDefault: l.isDefault,
          archived: l.archivedAt !== null,
          version: l.version,
        })),
        nextCursor: null,
      };
    });
  }

  createLocation(user: AuthUser, org: OrgContext, name: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await defaultLocation(tx, org.organizationId);
      const row = await tx.stockLocation.create({
        data: { organizationId: org.organizationId, name },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock_location.create',
        entity: 'stock_location',
        entityId: row.id,
        after: row,
      });
      return { id: row.id, name: row.name, isDefault: false, archived: false, version: 1 };
    });
  }

  updateLocation(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: { name?: string; archived?: boolean },
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.stockLocation.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Location');
      if (input.archived && before.isDefault)
        throw Errors.unprocessable('DEFAULT_LOCATION', 'The main location cannot be archived.');
      if (input.archived) {
        const held = await tx.stockLot.count({
          where: { locationId: id, quantity: { not: 0 } },
        });
        if (held)
          throw Errors.unprocessable('LOCATION_NOT_EMPTY', 'Move or count out its stock first.');
      }
      const result = await tx.stockLocation.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.archived !== undefined
            ? { archivedAt: input.archived ? (before.archivedAt ?? new Date()) : null }
            : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await tx.stockLocation.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock_location.update',
        entity: 'stock_location',
        entityId: id,
        before,
        after,
      });
      return {
        id: after.id,
        name: after.name,
        isDefault: after.isDefault,
        archived: after.archivedAt !== null,
        version: after.version,
      };
    });
  }

  // ---------------------------------------------------------------- movements

  receive(user: AuthUser, org: OrgContext, input: ReceiveInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertProducts(
        tx,
        org,
        input.lines.map((l) => l.productId),
      );
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      for (const l of input.lines) {
        await addStock(tx, {
          organizationId: org.organizationId,
          productId: l.productId,
          locationId,
          quantity: l.quantity,
          kind: 'receive',
          actorId: user.userId,
          expiresOn: l.expiresOn,
          lotCode: l.lotCode,
          reason: input.note,
        });
      }
      return { received: input.lines.length };
    });
  }

  /**
   * A store takes a supplier's completed delivery into stock, from the delivered quantities.
   * Supplier products are matched to the store's own products once and remembered.
   */
  receiveDelivery(
    user: AuthUser,
    org: OrgContext,
    deliveryId: string,
    input: ReceiveDeliveryInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const d = await tx.delivery.findFirst({
        where: { id: deliveryId, contractorOrgId: org.organizationId },
        include: { lines: true },
      });
      if (!d) throw Errors.notFound('Delivery');
      if (d.status === 'draft')
        throw Errors.unprocessable('DELIVERY_NOT_COMPLETED', 'Receive it once it is completed.');
      const already = await tx.stockMovement.findFirst({
        where: { organizationId: org.organizationId, refType: 'delivery', refId: d.id },
        select: { id: true },
      });
      if (already) throw Errors.conflict('ALREADY_RECEIVED', 'This delivery is already in stock.');
      const byProduct = new Map(input.lines.map((l) => [l.supplierProductId, l]));
      const ownIds = input.lines.flatMap((l) => (l.productId ? [l.productId] : []));
      if (ownIds.length) await this.assertProducts(tx, org, ownIds);
      const maps = await tx.supplierProductMap.findMany({
        where: {
          organizationId: org.organizationId,
          supplierProductId: { in: d.lines.map((l) => l.productId) },
        },
      });
      const mapped = new Map(maps.map((m) => [m.supplierProductId, m.productId]));
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      const unmatched: string[] = [];
      const plan: { line: (typeof d.lines)[number]; productId: string; quantity: number }[] = [];
      for (const line of d.lines) {
        const given = byProduct.get(line.productId);
        const quantity = given?.quantity ?? line.deliveredQuantity;
        if (quantity <= 0) continue;
        const productId = given?.productId ?? mapped.get(line.productId);
        if (!productId) {
          unmatched.push(line.productName);
          continue;
        }
        plan.push({ line, productId, quantity });
      }
      if (unmatched.length)
        throw Errors.unprocessable(
          'PRODUCT_MATCH_NEEDED',
          `Choose which of your products these are: ${unmatched.join(', ')}.`,
        );
      for (const p of plan) {
        const given = byProduct.get(p.line.productId);
        if (given?.productId && mapped.get(p.line.productId) !== given.productId) {
          await tx.supplierProductMap.upsert({
            where: {
              organizationId_supplierProductId: {
                organizationId: org.organizationId,
                supplierProductId: p.line.productId,
              },
            },
            create: {
              organizationId: org.organizationId,
              supplierOrgId: d.organizationId,
              supplierProductId: p.line.productId,
              productId: given.productId,
            },
            update: { productId: given.productId },
          });
        }
        await addStock(tx, {
          organizationId: org.organizationId,
          productId: p.productId,
          locationId,
          quantity: p.quantity,
          kind: 'receive',
          actorId: user.userId,
          expiresOn: given?.expiresOn,
          lotCode: given?.lotCode,
          refType: 'delivery',
          refId: d.id,
        });
      }
      return { received: plan.length };
    });
  }

  stockOut(user: AuthUser, org: OrgContext, input: StockOutInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertProducts(
        tx,
        org,
        input.lines.map((l) => l.productId),
      );
      const short: { productId: string; short: number }[] = [];
      for (const l of input.lines) {
        const r = await takeStock(tx, {
          organizationId: org.organizationId,
          productId: l.productId,
          quantity: l.quantity,
          kind: input.kind,
          actorId: user.userId,
          lotId: l.lotId,
          reason: input.reason,
        });
        if (r.short > 0) short.push({ productId: l.productId, short: r.short });
      }
      return { recorded: input.lines.length, short };
    });
  }

  /** An admin's correction: one signed movement, audited with the reason. */
  adjust(user: AuthUser, org: OrgContext, input: AdjustInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertProducts(tx, org, [input.productId]);
      if (input.quantity > 0) {
        let locationId = await resolveLocation(tx, org.organizationId, input.locationId);
        let expiresOn: string | null = null;
        let lotCode: string | null = null;
        if (input.lotId) {
          const lot = await tx.stockLot.findFirst({
            where: { id: input.lotId, organizationId: org.organizationId },
          });
          if (!lot) throw Errors.validation({ lotId: ['Unknown lot.'] });
          locationId = lot.locationId;
          expiresOn = iso(lot.expiresOn);
          lotCode = lot.lotCode;
        }
        await addStock(tx, {
          organizationId: org.organizationId,
          productId: input.productId,
          locationId,
          quantity: input.quantity,
          kind: 'adjust',
          actorId: user.userId,
          expiresOn,
          lotCode,
          reason: input.reason,
        });
      } else {
        await takeStock(tx, {
          organizationId: org.organizationId,
          productId: input.productId,
          quantity: -input.quantity,
          kind: 'adjust',
          actorId: user.userId,
          lotId: input.lotId,
          reason: input.reason,
        });
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.adjust',
        entity: 'product',
        entityId: input.productId,
        after: { quantity: input.quantity, lotId: input.lotId ?? null, reason: input.reason },
      });
      return { adjusted: input.quantity };
    });
  }

  /** A count sets what is on hand at a location; differences become count movements. */
  count(user: AuthUser, org: OrgContext, input: CountInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.assertProducts(
        tx,
        org,
        input.lines.map((l) => l.productId),
      );
      const locationId = await resolveLocation(tx, org.organizationId, input.locationId);
      const changes: { productId: string; before: number; counted: number }[] = [];
      for (const l of input.lines) {
        const lots = await tx.stockLot.findMany({
          where: { organizationId: org.organizationId, productId: l.productId, locationId },
          select: { quantity: true },
        });
        const before = lots.reduce((s, x) => s + x.quantity, 0);
        const diff = l.counted - before;
        if (diff > 0) {
          // Lots that went below zero (a shortfall) are filled back to zero first.
          let left = diff;
          const negative = await tx.stockLot.findMany({
            where: {
              organizationId: org.organizationId,
              productId: l.productId,
              locationId,
              quantity: { lt: 0 },
            },
          });
          const parts: { quantity: number; expiresOn: string | null; lotCode: string | null }[] =
            [];
          for (const lot of negative) {
            const fill = Math.min(left, -lot.quantity);
            if (fill > 0)
              parts.push({ quantity: fill, expiresOn: iso(lot.expiresOn), lotCode: lot.lotCode });
            left -= fill;
          }
          if (left > 0) parts.push({ quantity: left, expiresOn: null, lotCode: null });
          for (const part of parts) {
            await addStock(tx, {
              organizationId: org.organizationId,
              productId: l.productId,
              locationId,
              quantity: part.quantity,
              kind: 'count',
              actorId: user.userId,
              expiresOn: part.expiresOn,
              lotCode: part.lotCode,
              reason: 'Stock count',
            });
          }
        } else if (diff < 0) {
          await takeStock(tx, {
            organizationId: org.organizationId,
            productId: l.productId,
            locationId,
            quantity: -diff,
            kind: 'count',
            actorId: user.userId,
            reason: 'Stock count',
          });
        }
        if (diff !== 0) changes.push({ productId: l.productId, before, counted: l.counted });
      }
      if (changes.length) {
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'stock.count',
          entity: 'stock_location',
          entityId: locationId,
          after: { changes },
        });
      }
      return { counted: input.lines.length, changed: changes };
    });
  }

  movements(user: AuthUser, org: OrgContext, q: MovementsQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.stockMovement.findMany({
        where: {
          organizationId: org.organizationId,
          ...(q.product_id ? { productId: q.product_id } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: q.limit,
        include: {
          product: { select: { id: true, name: true } },
          lot: { select: { expiresOn: true, lotCode: true } },
        },
      });
      return {
        items: rows.map((m) => ({
          id: m.id,
          kind: m.kind,
          quantity: m.quantity,
          product: m.product,
          expiresOn: iso(m.lot?.expiresOn ?? null),
          lotCode: m.lot?.lotCode ?? null,
          reason: m.reason,
          refType: m.refType,
          refId: m.refId,
          actorId: m.actorId,
          createdAt: m.createdAt,
        })),
        nextCursor: null,
      };
    });
  }

  expiring(user: AuthUser, org: OrgContext, q: ExpiringQuery) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      const until = addDays(localDate(o.timezone), q.days);
      const lots = await tx.stockLot.findMany({
        where: {
          organizationId: org.organizationId,
          quantity: { gt: 0 },
          expiresOn: { not: null, lte: new Date(`${until}T00:00:00Z`) },
        },
        orderBy: [{ expiresOn: 'asc' }],
        include: {
          product: { select: { id: true, name: true } },
          location: { select: { id: true, name: true } },
        },
      });
      const today = localDate(o.timezone);
      return {
        items: lots.map((l) => ({
          lotId: l.id,
          product: l.product,
          location: l.location,
          quantity: l.quantity,
          expiresOn: iso(l.expiresOn),
          lotCode: l.lotCode,
          expired: iso(l.expiresOn)! < today,
        })),
        nextCursor: null,
      };
    });
  }

  settings(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await tx.organization.findUniqueOrThrow({ where: { id: org.organizationId } });
      return { expiryAlertDays: o.expiryAlertDays };
    });
  }

  updateSettings(user: AuthUser, org: OrgContext, days: number[]) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
      });
      const sorted = [...days].sort((a, b) => b - a);
      await tx.organization.update({
        where: { id: org.organizationId },
        data: { expiryAlertDays: sorted, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'stock.settings',
        entity: 'organization',
        entityId: org.organizationId,
        before: { expiryAlertDays: before.expiryAlertDays },
        after: { expiryAlertDays: sorted },
      });
      return { expiryAlertDays: sorted };
    });
  }

  /**
   * Daily job: lots that reached an alert threshold (or expired) tell the organization's admins,
   * each threshold once per lot.
   */
  async sendExpiryAlerts(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: { in: ['contractor', 'distributor'] } },
        select: { id: true, timezone: true, expiryAlertDays: true },
      }),
    );
    let sent = 0;
    for (const o of orgs) {
      if (!o.expiryAlertDays.length) continue;
      sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const today = localDate(o.timezone, now);
        const widest = Math.max(...o.expiryAlertDays);
        const lots = await tx.stockLot.findMany({
          where: {
            organizationId: o.id,
            quantity: { gt: 0 },
            expiresOn: { not: null, lte: new Date(`${addDays(today, widest)}T00:00:00Z`) },
          },
          include: { product: { select: { name: true } } },
        });
        let n = 0;
        let admins: string[] | null = null;
        for (const lot of lots) {
          const daysLeft = Math.round(
            (lot.expiresOn!.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
          );
          // The tightest threshold this lot has reached; -1 means expired.
          const reached =
            daysLeft < 0 ? -1 : Math.min(...o.expiryAlertDays.filter((d) => d >= daysLeft));
          if (!Number.isFinite(reached)) continue;
          if (lot.alertedDays !== null && lot.alertedDays <= reached) continue;
          admins ??= await this.notifications.admins(tx, o.id);
          await this.notifications.notify(tx, {
            organizationId: o.id,
            userIds: admins,
            type: daysLeft < 0 ? 'stock.expired' : 'stock.expiring',
            payload: {
              lotId: lot.id,
              productId: lot.productId,
              item: lot.product.name,
              quantity: lot.quantity,
              expiresOn: iso(lot.expiresOn),
              daysLeft,
            },
            dedupeKey: `stock:${lot.id}:${reached}`,
          });
          await tx.stockLot.update({ where: { id: lot.id }, data: { alertedDays: reached } });
          n += 1;
        }
        return n;
      });
    }
    return sent;
  }
}
