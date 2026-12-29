import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import {
  type CreateCustomCategoryInput,
  type MoveCustomItemsInput,
  type UpdateCustomCategoryInput,
} from './custom-suppliers.schemas';

type CategoryRow = { id: string; name: string; sortOrder: number; archivedAt: Date | null };

const shown = (c: CategoryRow & { version: number }) => ({
  id: c.id,
  name: c.name,
  sortOrder: c.sortOrder,
  archived: c.archivedAt !== null,
  version: c.version,
});
const audited = (c: CategoryRow) => ({
  name: c.name,
  sortOrder: c.sortOrder,
  archived: c.archivedAt !== null,
});

const IN_ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

/** The supplier's working categories, in the order the store gave them. */
export async function workingCategories(tx: Tx, org: OrgContext, supplierId: string) {
  const rows = await tx.customSupplierCategory.findMany({
    where: { organizationId: org.organizationId, supplierId, archivedAt: null },
    orderBy: IN_ORDER,
  });
  return rows.map(shown);
}

/** An item goes only into a working category of its own supplier. */
export async function assertCategory(tx: Tx, org: OrgContext, supplierId: string, id: string) {
  const c = await tx.customSupplierCategory.findFirst({
    where: { id, organizationId: org.organizationId, supplierId, archivedAt: null },
    select: { id: true, name: true },
  });
  if (!c) throw Errors.notFound('Category');
  return c;
}

/**
 * Makes the categories a new Manual supplier brings along, in the order given, and returns the id
 * for each name. Names that differ only in letter case become one category.
 */
export async function copyCategories(
  tx: Tx,
  org: OrgContext,
  supplierId: string,
  names: (string | null)[],
): Promise<Map<string, string>> {
  const byKey = new Map<string, string>();
  const ids = new Map<string, string>();
  for (const name of names) {
    if (name === null || ids.has(name)) continue;
    const key = name.toLowerCase();
    let id = byKey.get(key);
    if (!id) {
      const made = await tx.customSupplierCategory.create({
        data: { organizationId: org.organizationId, supplierId, name, sortOrder: byKey.size },
        select: { id: true },
      });
      id = made.id;
      byKey.set(key, id);
    }
    ids.set(name, id);
  }
  return ids;
}

/**
 * Decided 2026-12-29 (owner, issue 166): a Manual supplier's own categories (Drinks, Grocery), as in
 * that supplier's catalog. The store's product categories are not touched. Admins only, audited.
 * Removing one archives it: its items show under Other, and are back in it when it is brought back.
 */
@Injectable()
export class CustomSupplierCategoriesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Adding a name that was removed before brings that category back, with its items. */
  create(user: AuthUser, org: OrgContext, supplierId: string, input: CreateCustomCategoryInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.lockSupplier(tx, org, supplierId);
      await this.assertNameFree(tx, org, supplierId, input.name);
      const last = await tx.customSupplierCategory.aggregate({
        where: { organizationId: org.organizationId, supplierId, archivedAt: null },
        _max: { sortOrder: true },
      });
      const sortOrder = (last._max.sortOrder ?? -1) + 1;
      const removed = await tx.customSupplierCategory.findFirst({
        where: {
          organizationId: org.organizationId,
          supplierId,
          archivedAt: { not: null },
          name: { equals: input.name, mode: 'insensitive' },
        },
        orderBy: { archivedAt: 'desc' },
      });
      const after = removed
        ? await tx.customSupplierCategory.update({
            where: { id: removed.id },
            data: { name: input.name, sortOrder, archivedAt: null, version: { increment: 1 } },
          })
        : await tx.customSupplierCategory.create({
            data: {
              organizationId: org.organizationId,
              supplierId,
              name: input.name,
              sortOrder,
            },
          });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: removed ? 'custom_supplier_category.restore' : 'custom_supplier_category.create',
        entity: 'custom_supplier_category',
        entityId: after.id,
        ...(removed ? { before: audited(removed) } : {}),
        after: { supplierId, ...audited(after) },
      });
      return shown(after);
    });
  }

  /** Renames, moves (sortOrder is its place in the list, from 0), removes or brings back one. */
  update(
    user: AuthUser,
    org: OrgContext,
    supplierId: string,
    categoryId: string,
    version: number,
    input: UpdateCustomCategoryInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.lockSupplier(tx, org, supplierId);
      const before = await tx.customSupplierCategory.findFirst({
        where: { id: categoryId, organizationId: org.organizationId, supplierId },
      });
      if (!before) throw Errors.notFound('Category');
      if (before.version !== version) throw Errors.versionConflict();
      const working = !(input.archived ?? before.archivedAt !== null);
      const name = input.name ?? before.name;
      if (working) await this.assertNameFree(tx, org, supplierId, name, categoryId);
      let after = await tx.customSupplierCategory.update({
        where: { id: categoryId },
        data: {
          name,
          archivedAt: working ? null : (before.archivedAt ?? new Date()),
          version: { increment: 1 },
        },
      });
      const restored = working && before.archivedAt !== null;
      if (working && (input.sortOrder !== undefined || restored)) {
        const others = await tx.customSupplierCategory.findMany({
          where: {
            organizationId: org.organizationId,
            supplierId,
            archivedAt: null,
            id: { not: categoryId },
          },
          orderBy: IN_ORDER,
        });
        const place = Math.min(input.sortOrder ?? others.length, others.length);
        others.splice(place, 0, after);
        for (const [i, c] of others.entries())
          if (c.sortOrder !== i)
            await tx.customSupplierCategory.update({ where: { id: c.id }, data: { sortOrder: i } });
        after = { ...after, sortOrder: place };
      }
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action:
          !working && !before.archivedAt
            ? 'custom_supplier_category.archive'
            : 'custom_supplier_category.update',
        entity: 'custom_supplier_category',
        entityId: categoryId,
        before: audited(before),
        after: audited(after),
      });
      return shown(after);
    });
  }

  /**
   * Puts many items in one category at once, so sorting a list of hundreds is not one request per
   * item. Every item must be on this supplier's list, or nothing changes. Sending it again changes
   * nothing. One audit row keeps where each item was.
   */
  moveItems(user: AuthUser, org: OrgContext, supplierId: string, input: MoveCustomItemsInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.lockSupplier(tx, org, supplierId);
      const category = input.categoryId
        ? await assertCategory(tx, org, supplierId, input.categoryId)
        : null;
      const ids = [...new Set(input.itemIds)];
      const items = await tx.customSupplierItem.findMany({
        where: { id: { in: ids }, organizationId: org.organizationId, supplierId },
        select: { id: true, categoryId: true },
      });
      if (items.length !== ids.length) throw Errors.notFound('Item');
      const moving = items.filter((i) => i.categoryId !== input.categoryId);
      if (moving.length) {
        await tx.customSupplierItem.updateMany({
          where: {
            id: { in: moving.map((i) => i.id) },
            organizationId: org.organizationId,
            supplierId,
          },
          data: { categoryId: input.categoryId, version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'custom_supplier_item.categorize',
          entity: 'custom_supplier',
          entityId: supplierId,
          before: { items: moving },
          after: { categoryId: input.categoryId, category: category?.name ?? null },
        });
      }
      return { moved: moving.length };
    });
  }

  /** The store's own supplier, locked so two people never number or name categories at once. */
  private async lockSupplier(tx: Tx, org: OrgContext, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM custom_suppliers
      WHERE id = ${id}::uuid AND organization_id = ${org.organizationId}::uuid
      FOR UPDATE`;
    if (!rows.length) throw Errors.notFound('Supplier');
  }

  private async assertNameFree(
    tx: Tx,
    org: OrgContext,
    supplierId: string,
    name: string,
    exceptId?: string,
  ) {
    const same = await tx.customSupplierCategory.findFirst({
      where: {
        organizationId: org.organizationId,
        supplierId,
        archivedAt: null,
        name: { equals: name, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (same)
      throw Errors.conflict('NAME_TAKEN', 'This supplier already has a category with this name.');
  }
}
