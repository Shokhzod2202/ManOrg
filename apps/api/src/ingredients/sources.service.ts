import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { refreshSourceText, SOURCE_COLORS } from './sources';

const present = (r: { id: string; name: string; color: string; version: number }) => ({
  id: r.id,
  name: r.name,
  color: r.color,
  version: r.version,
});

/**
 * Decided 2026-11-29: the places ingredients are bought, with a colour each. Anyone who sees
 * ingredients sees them; admins add, rename, recolour and delete them. Every change is audited.
 */
@Injectable()
export class SourcesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.ingredientSource.findMany({
        where: { organizationId: org.organizationId, deletedAt: null },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return { items: rows.map(present) };
    });
  }

  create(user: AuthUser, org: OrgContext, input: { name: string; color?: string }) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await this.unique(tx, org, input.name);
      const count = await tx.ingredientSource.count({
        where: { organizationId: org.organizationId },
      });
      const row = await tx.ingredientSource.create({
        data: {
          organizationId: org.organizationId,
          name: input.name,
          color: input.color ?? SOURCE_COLORS[count % SOURCE_COLORS.length]!,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'ingredient_source.create',
        entity: 'ingredient_source',
        entityId: row.id,
        after: present(row),
      });
      return present(row);
    });
  }

  update(user: AuthUser, org: OrgContext, id: string, input: { name?: string; color?: string }) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      if (input.name !== undefined && input.name.toLowerCase() !== before.name.toLowerCase())
        await this.unique(tx, org, input.name);
      const row = await tx.ingredientSource.update({
        where: { id },
        data: { ...input, version: { increment: 1 } },
      });
      if (input.name !== undefined && input.name !== before.name)
        await refreshSourceText(tx, org.organizationId, id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'ingredient_source.update',
        entity: 'ingredient_source',
        entityId: id,
        before: present(before),
        after: present(row),
      });
      return present(row);
    });
  }

  /** Hides the place and takes it off its ingredients; the row stays (CLAUDE.md rule 10). */
  remove(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await this.find(tx, org, id);
      await tx.ingredientSource.update({
        where: { id },
        data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      await refreshSourceText(tx, org.organizationId, id);
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'ingredient_source.delete',
        entity: 'ingredient_source',
        entityId: id,
        before: present(before),
      });
    });
  }

  private async find(tx: Tx, org: OrgContext, id: string) {
    const row = await tx.ingredientSource.findFirst({
      where: { id, organizationId: org.organizationId, deletedAt: null },
    });
    if (!row) throw Errors.notFound('Place');
    return row;
  }

  private async unique(tx: Tx, org: OrgContext, name: string) {
    const taken = await tx.ingredientSource.findFirst({
      where: {
        organizationId: org.organizationId,
        deletedAt: null,
        name: { equals: name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (taken) throw Errors.conflict('SOURCE_EXISTS', 'A place with this name already exists.');
  }
}
