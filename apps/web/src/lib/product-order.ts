/**
 * Decided 2026-11-30: three ways to sort product lists, chosen by each person and kept on their
 * account. Custom is the admin's own order (dragged on Products); A to Z by name; by type puts
 * types A to Z with similar products together, in the custom order inside each type.
 */
export type ProductSort = 'custom' | 'name' | 'type';

export interface Sortable {
  name: string;
  sortOrder: number;
  typeName: string | null;
}

const byName = (a: Sortable, b: Sortable) => a.name.localeCompare(b.name);
const byCustom = (a: Sortable, b: Sortable) => a.sortOrder - b.sortOrder || byName(a, b);

export function sortProducts<T>(items: T[], mode: ProductSort, key: (x: T) => Sortable): T[] {
  const list = [...items];
  if (mode === 'name') return list.sort((a, b) => byName(key(a), key(b)));
  if (mode === 'custom') return list.sort((a, b) => byCustom(key(a), key(b)));
  return list.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    // Products without a type come last.
    if (ka.typeName !== kb.typeName) {
      if (ka.typeName === null) return 1;
      if (kb.typeName === null) return -1;
      return ka.typeName.localeCompare(kb.typeName);
    }
    return byCustom(ka, kb);
  });
}
