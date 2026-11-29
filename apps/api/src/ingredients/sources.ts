import { Errors } from '../common/errors';
import { type Tx } from '../database/prisma-client';

/** Decided 2026-11-29: the colours a new place gets in turn; any #rrggbb may be chosen. */
export const SOURCE_COLORS = [
  '#2563eb',
  '#16a34a',
  '#ea580c',
  '#9333ea',
  '#0d9488',
  '#dc2626',
  '#ca8a04',
  '#db2777',
];

/** The places by id, deleted ones included (an ingredient may still name one). */
export async function sourcesById(tx: Tx, organizationId: string) {
  const rows = await tx.ingredientSource.findMany({
    where: { organizationId },
    select: { id: true, name: true, color: true, deletedAt: true },
  });
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Turns what a client sent into place ids: the ids themselves (each a live place of this
 * organization), or names (older clients and the bot send "Market, Costco"); unknown names become
 * new places. Returns the ids and the joined names for the `source` text.
 */
export async function resolveSources(
  tx: Tx,
  organizationId: string,
  input: { sourceIds?: string[]; source?: string },
): Promise<{ sourceIds: string[]; source: string } | null> {
  if (input.sourceIds !== undefined) {
    const ids = [...new Set(input.sourceIds)];
    const rows = await tx.ingredientSource.findMany({
      where: { id: { in: ids }, organizationId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (rows.length !== ids.length) {
      throw Errors.validation({ sourceIds: ['Choose places from this organization’s list.'] });
    }
    const names = new Map(rows.map((r) => [r.id, r.name]));
    return { sourceIds: ids, source: ids.map((id) => names.get(id)).join(', ') };
  }
  if (input.source === undefined) return null;
  const wanted = [
    ...new Set(
      input.source
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
  const ids: string[] = [];
  for (const name of wanted) ids.push((await findOrCreate(tx, organizationId, name)).id);
  return { sourceIds: ids, source: wanted.join(', ') };
}

export async function findOrCreate(tx: Tx, organizationId: string, name: string) {
  const found = await tx.ingredientSource.findFirst({
    where: { organizationId, deletedAt: null, name: { equals: name, mode: 'insensitive' } },
  });
  if (found) return found;
  const count = await tx.ingredientSource.count({ where: { organizationId } });
  return tx.ingredientSource.create({
    data: { organizationId, name, color: SOURCE_COLORS[count % SOURCE_COLORS.length]! },
  });
}

/** Rewrites the joined names on the ingredients that use a place, after a rename or delete. */
export async function refreshSourceText(tx: Tx, organizationId: string, sourceId: string) {
  const [ingredients, names] = await Promise.all([
    tx.ingredient.findMany({
      where: { organizationId, sourceIds: { has: sourceId } },
      select: { id: true, sourceIds: true },
    }),
    sourcesById(tx, organizationId),
  ]);
  for (const i of ingredients) {
    const live = i.sourceIds.filter((id) => names.get(id) && !names.get(id)!.deletedAt);
    await tx.ingredient.update({
      where: { id: i.id },
      data: {
        sourceIds: live,
        source: live.map((id) => names.get(id)!.name).join(', '),
      },
    });
  }
}
