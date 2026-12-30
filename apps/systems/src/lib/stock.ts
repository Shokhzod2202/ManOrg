import { mark, scanConfirmCopy } from '../shared';
import type { StockMove } from './outbox';

/** One batch of an item on the shelf. */
export interface Lot {
  id: string;
  quantity: number;
  expiresOn: string | null;
  lotCode: string | null;
  location: { name: string };
}
/** An item with what is on hand (GET /market/stock). */
export interface StockRow {
  productId: string;
  name: string;
  productCode?: string | null;
  categoryId?: string | null;
  barcodes?: string[];
  onHand: number;
  sellingStopped?: boolean;
  needsCount?: boolean;
  nearestExpiry: string | null;
  expired: boolean;
  lots: Lot[];
}

/** The four stock buttons, in the website's order for a 2 by 2 grid. */
export const MOVES = [
  ['receive', mark('Stock in')],
  ['count', mark('Log Count')],
  ['waste', mark('Write off')],
  ['sale', mark('Sold')],
] as const;
export type Move = (typeof MOVES)[number][0];
export const moveLabel = (m: Move): string => MOVES.find((x) => x[0] === m)![1];

export interface MoveInput {
  move: Move;
  productId: string;
  quantity: number;
  /** YYYY-MM-DD or empty. */
  expiresOn: string;
  /** The price printed on a scale label, kept with a sale. */
  unitPrice?: number;
  reason?: string;
}

/** The amount typed, or null when it cannot be saved. */
export function amountOf(move: Move, text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,6}$/.test(t)) return null;
  const n = Number(t);
  return move === 'count' || n > 0 ? n : null;
}

/** What is sent for one of the four buttons. */
export function moveBody(i: MoveInput): StockMove {
  const date = i.expiresOn || undefined;
  if (i.move === 'count')
    return {
      kind: 'stock',
      move: 'count',
      // Without a date the count is the whole shelf; with one, all of it has that date.
      body: { lines: [{ productId: i.productId, counted: i.quantity, expiresOn: date }] },
    };
  if (i.move === 'receive')
    return {
      kind: 'stock',
      move: 'receive',
      body: { lines: [{ productId: i.productId, quantity: i.quantity, expiresOn: date }] },
    };
  return {
    kind: 'stock',
    move: 'out',
    body: {
      kind: i.move,
      reason: i.reason || undefined,
      lines: [
        {
          productId: i.productId,
          quantity: i.quantity,
          unitPrice: i.move === 'sale' ? i.unitPrice : undefined,
        },
      ],
    },
  };
}

/** What will change, in plain words, before it is saved. */
export const moveWords = (i: MoveInput, stock: Pick<StockRow, 'onHand' | 'lots'> | null) =>
  scanConfirmCopy({
    mode: i.move,
    quantity: i.quantity,
    expiresOn: i.expiresOn,
    onHand: stock?.onHand ?? 0,
    lots: stock?.lots ?? [],
  });
