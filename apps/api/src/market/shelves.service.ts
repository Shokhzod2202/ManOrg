import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';

/** What a shelf label says: one or two letters and a number (A1, B12). */
export const shelfCode = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(z.string().regex(/^[A-Z]{1,2}[1-9]\d{0,2}$/, 'Use a letter and a number, like A1.'));

export const shelvesSettingSchema = z.strictObject({ on: z.boolean() });
export const placeOnShelfSchema = z.strictObject({
  /** Null takes the products off their shelf. */
  shelf: shelfCode.nullable(),
  productIds: z.array(z.uuid()).min(1).max(200),
});

/** A1, A2, A10, B1: by letters, then by number. */
export function byShelf(a: string, b: string): number {
  const [la, na] = [a.replace(/\d+$/, ''), Number(/\d+$/.exec(a)?.[0] ?? 0)];
  const [lb, nb] = [b.replace(/\d+$/, ''), Number(/\d+$/.exec(b)?.[0] ?? 0)];
  return la.length - lb.length || la.localeCompare(lb) || na - nb;
}

/**
 * Decided 2026-12-30: which shelf a product is on, for shops that turn it on. Staff scan a shelf's
 * label and then the products on it. A product has one shelf: scanning it on another one moves it.
 * Turning it off keeps what was recorded, for when it is turned on again.
 */
@Injectable()
export class ShelvesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(user: AuthUser, org: OrgContext) {
    this.storeOnly(org);
    return this.db.run(dbContext(user, org), (tx) => this.read(tx, org.organizationId));
  }

  turn(user: AuthUser, org: OrgContext, on: boolean) {
    this.storeOnly(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.isOn(tx, org.organizationId);
      if (before !== on) {
        await tx.organization.update({
          where: { id: org.organizationId },
          data: { shelvesOn: on, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'shelves.settings',
          entity: 'organization',
          entityId: org.organizationId,
          before: { shelvesOn: before },
          after: { shelvesOn: on },
        });
      }
      return this.read(tx, org.organizationId);
    });
  }

  place(user: AuthUser, org: OrgContext, input: z.infer<typeof placeOnShelfSchema>) {
    this.storeOnly(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      if (!(await this.isOn(tx, org.organizationId)))
        throw Errors.conflict('SHELVES_OFF', 'Shelf locations are turned off for this shop.');
      const ids = [...new Set(input.productIds)];
      const products = await tx.product.findMany({
        where: { id: { in: ids }, organizationId: org.organizationId, deletedAt: null },
        select: { id: true, name: true, shelf: true },
      });
      if (products.length !== ids.length)
        throw Errors.validation({ productIds: ['Unknown product.'] });
      const moved = products.filter((p) => p.shelf !== input.shelf);
      // The product's version stays: an open product form is not out of date because of its shelf.
      await tx.product.updateMany({
        where: { id: { in: moved.map((p) => p.id) }, organizationId: org.organizationId },
        data: { shelf: input.shelf },
      });
      for (const p of moved)
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'product.shelf',
          entity: 'product',
          entityId: p.id,
          before: { shelf: p.shelf },
          after: { shelf: input.shelf },
        });
      return {
        shelf: input.shelf,
        /** Where each one was, so it can be put back. */
        items: products.map((p) => ({ productId: p.id, name: p.name, before: p.shelf })),
      };
    });
  }

  private async read(tx: Tx, organizationId: string) {
    const on = await this.isOn(tx, organizationId);
    const products = on
      ? await tx.product.findMany({
          where: { organizationId, deletedAt: null, sellingStoppedAt: null },
          select: {
            id: true,
            name: true,
            productCode: true,
            shelf: true,
            barcodes: { select: { barcode: true }, orderBy: { barcode: 'asc' } },
          },
          orderBy: { name: 'asc' },
        })
      : [];
    return {
      on,
      shelves: [...new Set(products.flatMap((p) => (p.shelf ? [p.shelf] : [])))].sort(byShelf),
      items: products.map((p) => ({
        productId: p.id,
        name: p.name,
        productCode: p.productCode,
        shelf: p.shelf,
        barcodes: p.barcodes.map((b) => b.barcode),
      })),
    };
  }

  private async isOn(tx: Tx, id: string) {
    return (await tx.organization.findUniqueOrThrow({ where: { id }, select: { shelvesOn: true } }))
      .shelvesOn;
  }

  private storeOnly(org: OrgContext) {
    if (org.organizationType !== 'contractor') throw Errors.forbidden();
  }
}
