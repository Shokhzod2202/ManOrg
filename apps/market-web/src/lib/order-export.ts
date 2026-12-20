import { shortDate, won } from './format';
import { t } from './i18n';

/**
 * Decided 2026-12-18 (owner): the supplier who opens a store's order link can copy the order
 * and download it. Copy gives plain text to paste into a chat or notes app; Download gives a
 * spreadsheet file (CSV, with a byte-order mark so Excel shows Korean names). Both use the order
 * as the store last saw it, so they match what the store has.
 */
export interface ExportLine {
  name: string;
  barcode: string | null;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  quantity: number;
  price: number | null;
  supplierQuantity: number | null;
  outOfStock: boolean;
  finalQuantity: number;
  unitPrice: number | null;
  amount: number | null;
}
export interface ExportOrder {
  store: { name: string; phone: string | null; address: string | null };
  supplierName: string;
  number: number;
  pickupOn: string;
  note: string | null;
  supplierNote: string | null;
  total: number;
  lines: ExportLine[];
}

const ordered = (l: ExportLine) =>
  l.unit === 'box'
    ? t('Ordered {n} box ({pieces} pcs)', { n: l.quantity, pieces: l.quantity * l.unitsPerBox })
    : t('Ordered {n} pcs', { n: l.quantity });

/** The whole order as plain text, one item per numbered line. */
export function orderText(o: ExportOrder): string {
  const head = [
    t('Order #{n} for {supplier}', { n: o.number, supplier: o.supplierName }),
    o.store.name,
    [o.store.address, o.store.phone].filter(Boolean).join(' · '),
    t('Pickup {date}', { date: shortDate(o.pickupOn) }),
    o.note ? `${t('Note')}: ${o.note}` : '',
  ].filter(Boolean);
  const lines = o.lines.map((l, i) => {
    const parts = [
      `${i + 1}. ${l.name}`,
      `   ${ordered(l)}${l.price !== null ? ` · ${won(l.price)}` : ''}`,
    ];
    if (l.barcode) parts.push(`   ${l.barcode}`);
    if (l.outOfStock) parts.push(`   ${t('Out of stock')}`);
    else if (l.supplierQuantity !== null && l.supplierQuantity !== l.quantity)
      parts.push(`   ${t('Coming: {n}', { n: l.finalQuantity })}`);
    return parts.join('\n');
  });
  const foot = [
    o.total > 0 ? `${t('Total')}: ${won(o.total)}` : '',
    o.supplierNote ? `${t('Note to the store')}: ${o.supplierNote}` : '',
  ].filter(Boolean);
  return [head.join('\n'), lines.join('\n'), foot.join('\n')].filter(Boolean).join('\n\n');
}

const cell = (v: string | number | null) => {
  if (v === null) return '';
  const s = String(v);
  // Quote every text cell; a leading = + - @ is kept as text so a spreadsheet never runs it.
  return typeof v === 'number' ? s : `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** The order as CSV rows: one header row, then one row per item. */
export function orderCsv(o: ExportOrder): string {
  const header = [
    '#',
    t('Item'),
    t('Barcode'),
    t('Unit'),
    t('Ordered'),
    t('Pieces'),
    t('Coming'),
    t('Out of stock'),
    t('Price'),
    t('Amount'),
  ];
  const rows = o.lines.map((l, i) => [
    i + 1,
    l.name,
    l.barcode,
    l.unit === 'box' ? t('box') : t('pcs'),
    l.quantity,
    l.unit === 'box' ? l.quantity * l.unitsPerBox : l.quantity,
    l.outOfStock ? 0 : l.finalQuantity,
    l.outOfStock ? t('Yes') : '',
    l.unitPrice ?? l.price,
    l.amount,
  ]);
  return '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** File name for the download: order-12-2026-12-19.csv */
export const orderFileName = (o: Pick<ExportOrder, 'number' | 'pickupOn'>) =>
  `order-${o.number}-${o.pickupOn}.csv`;
