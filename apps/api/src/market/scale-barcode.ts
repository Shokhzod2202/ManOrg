/**
 * Decided 2026-12-09 (owner): weighed items carry a label printed by the store's CAS scale. The
 * item is registered on the POS by its scale item code with no price (e.g. "0007"); the scale
 * sets the price. The label's EAN-13 barcode is 2, the item code in 5 digits, the price in 6
 * digits, then the check digit:
 *
 *   2 00007 011900 6  →  item 0007 · 11,900 won
 *
 * The item is found by its item code (saved as one of its barcodes); one label is one pack, sold
 * at the printed price.
 */
export interface ScaleLabel {
  /** The item code as the store's POS registers it, 4 digits (item 7 → "0007"). */
  itemCode: string;
  /** The price printed for this pack, in won. */
  price: number;
}

/** True when the 13th digit is the EAN-13 check digit of the first 12. */
export function validEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

/** The item code and price in a scale label, or null for any other barcode. */
export function parseScaleBarcode(code: string): ScaleLabel | null {
  const c = code.trim();
  if (!c.startsWith('2') || !validEan13(c)) return null;
  const item = Number(c.slice(1, 6));
  return { itemCode: String(item).padStart(4, '0'), price: Number(c.slice(6, 12)) };
}

/**
 * The barcodes an item may be saved under for this label: its item code written with or without
 * leading zeros ("7", "07", "0007", "00007"), as different tills write it.
 */
export function scaleItemBarcodes(code: string): string[] {
  const s = parseScaleBarcode(code);
  if (!s) return [];
  const n = String(Number(s.itemCode));
  const out: string[] = [];
  for (let w = n.length; w <= 5; w++) out.push(n.padStart(w, '0'));
  return out;
}
