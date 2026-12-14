/**
 * Decided 2026-12-14 (owner): the public catalog link card. Pure helpers shared by the card
 * endpoint. A wrong or turned-off link never reaches these with another organization's rows.
 */

/** Newest change among the link, the organization and its visible products, as epoch ms. */
export function catalogVersion(dates: (Date | null | undefined)[]): string {
  let max = 0;
  for (const d of dates) {
    const t = d?.getTime();
    if (t !== undefined && Number.isFinite(t) && t > max) max = t;
  }
  return String(max);
}

/** Up to three category names, busiest first. Ties break by name so the line stays stable. */
export function topCategoryNames(rows: { name: string; count: number }[], limit = 3): string[] {
  return [...rows]
    .map((r) => ({ name: r.name.trim(), count: r.count }))
    .filter((r) => r.name && r.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((r) => r.name);
}

/**
 * Up to `limit` pictures. Promoted products come first, in the promotion's order; the rest keep
 * the order they were given (catalog sort). A product is included once.
 */
export function pickCatalogPhotos<T extends { id: string }>(
  promoIds: string[],
  pictured: T[],
  limit = 6,
): T[] {
  const byId = new Map(pictured.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const out: T[] = [];
  const push = (p: T | undefined) => {
    if (!p || seen.has(p.id) || out.length >= limit) return;
    seen.add(p.id);
    out.push(p);
  };
  for (const id of promoIds) push(byId.get(id));
  for (const p of pictured) push(p);
  return out;
}
