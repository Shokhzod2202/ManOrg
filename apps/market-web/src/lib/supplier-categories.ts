/** Decided 2026-12-29 (owner, issue 166): one of a Manual supplier's own categories. */
export interface SupplierCategory {
  id: string;
  name: string;
  sortOrder: number;
  version: number;
}

/** The items in no category. */
export const OTHER = 'other';
/** What a list shows: '' is all, OTHER the items in no category, else a category id. */
export type CatFilter = string;

export function inCategory(cat: CatFilter, i: { categoryId?: string | null }): boolean {
  return cat === '' || (cat === OTHER ? !i.categoryId : i.categoryId === cat);
}

/** What a category choice sends: null for Other. */
export const categoryValue = (v: string): string | null => (v === OTHER ? null : v);
