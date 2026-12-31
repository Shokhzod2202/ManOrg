/** The lines as one string, to tell whether they changed since the truck last saved them. */
export const keyOf = (qty: Record<string, number>) =>
  JSON.stringify(
    Object.entries(qty)
      .filter(([, n]) => n > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  );

/** The categories in a catalog, in the order it lists them, each with its product count. */
export function categoriesOf(
  items: { type?: { id: string; name: string } | null }[],
): { id: string; name: string; n: number }[] {
  const out = new Map<string, { id: string; name: string; n: number }>();
  for (const i of items) {
    if (!i.type) continue;
    const c = out.get(i.type.id);
    if (c) c.n += 1;
    else out.set(i.type.id, { id: i.type.id, name: i.type.name, n: 1 });
  }
  return [...out.values()];
}
