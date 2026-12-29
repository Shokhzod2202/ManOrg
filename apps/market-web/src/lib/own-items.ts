/**
 * Decided 2026-12-29 (issue 164): on a Manual supplier's order the item goes by the name the
 * supplier knows. The store's own product name stays beside it for the store's people.
 */
export function supplierNamed<T extends { name: string; supplierName: string | null }>(
  i: T,
): T & { ownName: string } {
  return { ...i, name: i.supplierName ?? i.name, ownName: i.name };
}
