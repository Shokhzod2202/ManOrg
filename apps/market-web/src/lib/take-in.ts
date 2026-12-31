/** Taking a delivery into stock, and back out of it, for the website and the phone app alike. */
export interface TakeInPreview {
  received: boolean;
  canCreate: boolean;
  lines: {
    supplierProductId: string;
    productName: string;
    deliveredQuantity: number;
    barcodes: string[];
    match: { id: string; name: string; by: 'barcode' | 'remembered' } | null;
  }[];
}
export interface TakeInRow {
  productId: string;
  quantity: string;
  expiresOn: string;
}

/** "new": add the supplier's product as a new item of this store. */
export const NEW = 'new';

/** Every line starts on the matched item, else on a new one for who may add items. */
export const takeInRows = (p: TakeInPreview): Record<string, TakeInRow> =>
  Object.fromEntries(
    p.lines.map((l) => [
      l.supplierProductId,
      {
        productId: l.match?.id ?? (p.canCreate ? NEW : ''),
        quantity: String(l.deliveredQuantity),
        expiresOn: '',
      },
    ]),
  );

/** What is saved: an item is named only where it is not the matched one. */
export const takeInLines = (p: TakeInPreview, rows: Record<string, TakeInRow>) =>
  p.lines.map((l) => {
    const r = rows[l.supplierProductId]!;
    const keep = r.productId === l.match?.id;
    return {
      supplierProductId: l.supplierProductId,
      ...(r.productId === NEW
        ? { create: true }
        : r.productId && !keep
          ? { productId: r.productId }
          : {}),
      quantity: Number(r.quantity),
      expiresOn: r.expiresOn || undefined,
    };
  });

export interface StockState {
  received: boolean;
  /** Decided 2026-12-12 (owner): the store's Auto Stock In switch and what it did here. */
  autoStockIn?: { on: boolean; received: boolean; corrected: boolean };
  takeOut: {
    correction: 'pending' | 'approved' | 'rejected';
    lines: { productId: string; productName: string; inStock: number; suggested: number }[];
  } | null;
}
