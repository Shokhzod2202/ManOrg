/**
 * Decided 2026-12-09 (owner): weighed items carry a label printed by the store's scale (CAS). Its
 * EAN-13 barcode starts with 2 and holds the item's scale code and the price of that pack:
 *
 *   2 000070 11900 6  →  scale code 2000070 (first 7 digits) · price 11,900 won · check digit
 *
 * The item is found by its scale code (saved as one of its barcodes); the price is what that pack
 * sells for. This is the CAS default "price in the barcode" layout the kiosk also reads.
 */
export interface ScaleLabel {
  /** The first 7 digits: 2, then the item's code on the scale. Saved as the item's barcode. */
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

/** The scale code and price in a scale label, or null for any other barcode. */
export function parseScaleBarcode(code: string): ScaleLabel | null {
  const c = code.trim();
  if (!c.startsWith('2') || !validEan13(c)) return null;
  return { itemCode: c.slice(0, 7), price: Number(c.slice(7, 12)) };
}
