import { mark } from './mark';

/**
 * Plain-language preview of a Scan card save, from the stock already on screen.
 * An empty expiry on Log Count is the whole amount on hand. A date is one batch:
 * the lot with that expiry and no lot code, the same lot the count API sets.
 * Write off and Sold stop at 0, matching the shelf.
 */
const STOCK_IN = mark('Stock in: adds {add} → stock goes from {before} to {after}');
const STOCK_IN_BATCH = mark(
  'Stock in: adds {add} to the batch expiring {expiresOn}: {before} → {after}. Stock goes from {totalBefore} to {totalAfter}.',
);
const COUNT_ALL = mark('Log Count: sets total stock to {counted} (now {now})');
const COUNT_BATCH = mark(
  'Log Count: batch expiring {expiresOn}: {before} → {counted}. Total stock goes from {totalBefore} to {totalAfter}.',
);
const WRITE_OFF = mark('Write off: removes {remove} → stock goes from {before} to {after}');
const SOLD = mark('Sold: removes {remove} → stock goes from {before} to {after}');

export interface ScanLotQty {
  quantity: number;
  expiresOn: string | null;
  lotCode?: string | null;
}

export interface ScanConfirmCopy {
  key: string;
  vars: Record<string, string | number>;
}

/** Quantity of the lot a dated count or stock-in would change, or 0 when it does not exist yet. */
export function batchOnHand(lots: ScanLotQty[], expiresOn: string): number {
  return lots
    .filter((l) => l.expiresOn === expiresOn && (l.lotCode == null || l.lotCode === ''))
    .reduce((sum, l) => sum + l.quantity, 0);
}

export function scanConfirmCopy(input: {
  mode: 'receive' | 'count' | 'waste' | 'sale';
  quantity: number;
  /** YYYY-MM-DD, or '' when the date was left empty. */
  expiresOn: string;
  onHand: number;
  lots: ScanLotQty[];
}): ScanConfirmCopy {
  const onHand = input.onHand;
  const q = input.quantity;
  const date = input.expiresOn.trim();
  if (input.mode === 'receive') {
    if (date) {
      const before = batchOnHand(input.lots, date);
      return {
        key: STOCK_IN_BATCH,
        vars: {
          add: q,
          expiresOn: date,
          before,
          after: before + q,
          totalBefore: onHand,
          totalAfter: onHand + q,
        },
      };
    }
    return { key: STOCK_IN, vars: { add: q, before: onHand, after: onHand + q } };
  }
  if (input.mode === 'count') {
    if (date) {
      const before = batchOnHand(input.lots, date);
      return {
        key: COUNT_BATCH,
        vars: {
          expiresOn: date,
          before,
          counted: q,
          totalBefore: onHand,
          totalAfter: onHand - before + q,
        },
      };
    }
    return { key: COUNT_ALL, vars: { counted: q, now: onHand } };
  }
  const after = Math.max(0, onHand - q);
  return {
    key: input.mode === 'waste' ? WRITE_OFF : SOLD,
    vars: { remove: q, before: onHand, after },
  };
}
