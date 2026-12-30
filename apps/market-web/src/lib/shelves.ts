/** Decided 2026-12-30: what a printed shelf label holds, so a scan of it is never a product. */
const PREFIX = 'SHELF:';
const CODE = /^[A-Z]{1,2}[1-9]\d{0,2}$/;

/** A1 from "a1" or " A 1 "; null when it is not a shelf's name. */
export function shelfName(text: string): string | null {
  const code = text.replace(/\s+/g, '').toUpperCase();
  return CODE.test(code) ? code : null;
}
export const labelText = (shelf: string) => `${PREFIX}${shelf}`;
/** The shelf of a scanned label, or null for anything else (a product's barcode). */
export function labelShelf(code: string): string | null {
  const c = code.trim().toUpperCase();
  return c.startsWith(PREFIX) ? shelfName(c.slice(PREFIX.length)) : null;
}

/** The labels to print: rows A, B, C... each with shelves 1 to `each`. */
export function labelsFor(rows: number, each: number): string[] {
  const out: string[] = [];
  for (let r = 0; r < Math.min(26, rows); r++)
    for (let n = 1; n <= Math.min(30, each); n++) out.push(`${String.fromCharCode(65 + r)}${n}`);
  return out;
}
