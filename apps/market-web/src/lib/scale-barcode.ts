/**
 * Decided 2026-12-09 (owner): a weighed item's label from the store's scale (CAS) has an EAN-13
 * barcode that starts with 2: the first 7 digits are the item's scale code, the next 5 the price
 * of that pack. Same rule as apps/api/src/market/scale-barcode.ts.
 */
export interface ScaleLabel {
  itemCode: string;
  price: number;
}

export function validEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(code[12]);
}

export function parseScaleBarcode(code: string): ScaleLabel | null {
  const c = code.trim();
  if (!c.startsWith('2') || !validEan13(c)) return null;
  return { itemCode: c.slice(0, 7), price: Number(c.slice(7, 12)) };
}

/** What to save as an item's barcode: a scale label's scale code, else the code as typed. */
export const barcodeToSave = (code: string) => parseScaleBarcode(code)?.itemCode ?? code.trim();
