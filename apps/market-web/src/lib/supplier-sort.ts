/**
 * Decided 2026-12-07 (owner): suppliers in the order this person set; any not in it yet (a new
 * supplier) follow, A to Z. Waiting ones come last.
 */
export function sortSuppliers<
  T extends { status: string; organization: { id: string; name: string } },
>(items: T[], saved: readonly string[] = []): T[] {
  const rank = new Map(saved.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const wait = Number(a.status === 'pending') - Number(b.status === 'pending');
    if (wait) return wait;
    const ra = rank.get(a.organization.id) ?? Number.MAX_SAFE_INTEGER;
    const rb = rank.get(b.organization.id) ?? Number.MAX_SAFE_INTEGER;
    return ra - rb || a.organization.name.localeCompare(b.organization.name);
  });
}

/** Moves one supplier up or down; returns the new order of ids. */
export function move(ids: string[], id: string, by: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}
