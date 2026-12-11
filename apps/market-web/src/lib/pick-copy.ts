/**
 * Decided 2026-12-11 (owner): the pick list copies three ways, so a store can paste it into its
 * inventory app in bulk. "by Product Code" (the default) gives one "code - amount" line per item,
 * "by Barcode" one "barcode - amount" line, and "Full copy" the whole table as before. The amount
 * is always in units, the way the order stores it, because a unit barcode counts one unit per
 * scan. An item with no code (or no unit barcode) has nothing to paste, so it is left out and the
 * screen names it, rather than filled with something the other app would not recognise.
 */
export const COPY_TYPES = ['code', 'barcode', 'full'] as const;
export type CopyType = (typeof COPY_TYPES)[number];

export interface PickLine {
  code: string | null;
  barcode: string | null;
  name: string;
  quantity: number;
}

export interface PickCopy {
  text: string;
  /** Names of the items left out because they have no code or barcode to copy. */
  missing: string[];
}

/** The text to copy for one copy type; `full` is the table row as it is shown. */
export function pickCopy<T extends PickLine>(
  items: T[],
  type: CopyType,
  fullRow: (i: T) => string,
): PickCopy {
  if (type === 'full') return { text: items.map(fullRow).join('\n'), missing: [] };
  const key = (i: T) => (type === 'code' ? i.code : i.barcode)?.trim() || null;
  const kept = items.filter((i) => key(i) !== null);
  return {
    text: kept.map((i) => `${key(i)} - ${i.quantity}`).join('\n'),
    missing: items.filter((i) => key(i) === null).map((i) => i.name),
  };
}
