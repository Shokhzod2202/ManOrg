/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-pos-sales-file.md): turns the rows of a POS sales
 * file into the sales of each day. It guesses which column is which from the headings; the person
 * sees the guess and can change it.
 */
export const FIELDS = [
  'day',
  'time',
  'barcode',
  'code',
  'name',
  'quantity',
  'amount',
  'price',
] as const;
export type Field = (typeof FIELDS)[number];
/** The column each field is in; -1 when the file has none. */
export type Columns = Record<Field, number>;

export interface FileSale {
  day: string;
  /** "14" when the file has the time, else null. */
  hour: string | null;
  barcode?: string;
  code?: string;
  name?: string;
  quantity: number;
  /** What was charged for the whole line; null when the file does not say. */
  amount: number | null;
}

/** Headings as Korean POS back offices, HAYDAR and English files write them, best match first. */
const HEADINGS: Record<Field, RegExp[]> = {
  day: [
    /^(판매|매출|영업|거래|결제|주문)?(일자|날짜|일시|시각일자)$/,
    /date|day|일자|날짜|일시|дата|sana/,
  ],
  time: [/^(판매|거래|결제|주문)?(시간|시각|시간대)$/, /^(time|hour)$|시간|время|soat/],
  barcode: [/바코드|barcode|ean|gtin|штрих|shtrix/],
  code: [
    /^(상품|품목|제품|메뉴)?코드$/,
    /(상품|품목|제품|메뉴)(코드|번호)|sku|(product|item)(code|no|id)|код|kod/,
  ],
  name: [
    /^(상품|품목|제품|메뉴|단품)(명|이름)$/,
    /상품명|품목명|메뉴명|품명|(product|item)(name)?$|^name$|상품|품목|메뉴|товар|название|mahsulot|nomi/,
  ],
  quantity: [/^(판매|매출|총|순)?(판매)?수량$/, /수량|qty|quantity|units|^sold$|кол|soni|miqdor/],
  // Money the customer paid, after discounts, before anything else called an amount.
  amount: [
    /실매출|순매출|실판매|결제금액|받은금액/,
    /^(판매|매출|총|합계)?(금액|매출액|판매액|매출|합계)$/,
    /총매출|금액|amount|total|sales|revenue|сумма|summa|jami/,
  ],
  price: [/^(판매)?(단가|가격|판매가)$/, /단가|판매가|price|цена|narx/],
};
const squash = (s: string) => s.toLowerCase().replace(/[\s()[\]_\-./:·*₩]/g, '');

const NONE: Columns = {
  day: -1,
  time: -1,
  barcode: -1,
  code: -1,
  name: -1,
  quantity: -1,
  amount: -1,
  price: -1,
};

function columnsOf(row: string[]): Columns {
  const cells = row.map(squash);
  const out = { ...NONE };
  const taken = new Set<number>();
  for (const f of FIELDS) {
    for (const pattern of HEADINGS[f]) {
      // A discount or the tax is never the amount, and a cost is never the price.
      const at = cells.findIndex(
        (c, i) =>
          c &&
          !taken.has(i) &&
          pattern.test(c) &&
          !/할인|부가세|세액|원가|매입|취소|반품|비율|구성비/.test(c),
      );
      if (at >= 0) {
        out[f] = at;
        taken.add(at);
        break;
      }
    }
  }
  return out;
}

/** The heading row (within the first rows: exports start with a title) and what it says. */
export function guessColumns(rows: string[][]): { header: number; columns: Columns } {
  let best = { header: -1, columns: { ...NONE }, score: 0 };
  rows.slice(0, 20).forEach((row, header) => {
    const columns = columnsOf(row);
    const score = FIELDS.filter((f) => columns[f] >= 0).length;
    // Headings are words, so a row of sales never counts as one.
    if (score > best.score && row.filter((c) => c && !/\d{3}/.test(c)).length >= score)
      best = { header, columns, score };
  });
  return best.score >= 2
    ? { header: best.header, columns: best.columns }
    : { header: -1, columns: { ...NONE } };
}

/** "1,200", "₩1,200", "(3)", "-3", "3.0"; null when it is not a number. */
export function toNumber(text: string | undefined): number | null {
  const s = (text ?? '')
    .replace(/[,\s₩\\원개]/g, '')
    .replace(/^\((.+)\)$/, '-$1')
    .replace(/^[△▲]/, '-');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const pad = (n: number | string) => String(n).padStart(2, '0');

/** The day (and hour) a cell names: 2026-12-01, 2026.12.1, 20261201, 26/12/01, Excel's own number. */
export function toDay(text: string | undefined): { day: string; hour: string | null } | null {
  const s = (text ?? '').trim();
  let y: number, m: number, d: number;
  let rest: string;
  const full = /^(\d{4}|\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?(.*)$/.exec(s);
  const solid = /^(20\d{2})(\d{2})(\d{2})(.*)$/.exec(s);
  if (full) {
    y = Number(full[1]) + (full[1]!.length === 2 ? 2000 : 0);
    [m, d, rest] = [Number(full[2]), Number(full[3]), full[4]!];
  } else if (solid) {
    [y, m, d, rest] = [Number(solid[1]), Number(solid[2]), Number(solid[3]), solid[4]!];
    if (/^\d{4,6}$/.test(rest)) rest = `${rest.slice(0, 2)}:${rest.slice(2, 4)}`;
  } else if (/^4\d{4}(\.\d+)?$/.test(s)) {
    // Excel counts days from 1899-12-30; the part after the point is the time.
    const at = new Date(Math.round((Number(s) - 25569) * 86_400) * 1000);
    return {
      day: at.toISOString().slice(0, 10),
      hour: s.includes('.') ? pad(at.getUTCHours()) : null,
    };
  } else return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return { day: at.toISOString().slice(0, 10), hour: toHour(rest) };
}

/** "14:05", "오후 2:05", "14시", "14", "14~15", Excel's part of a day. */
export function toHour(text: string | undefined): string | null {
  const s = (text ?? '').trim();
  if (/^0?\.\d+$/.test(s)) return pad(Math.floor(Number(s) * 24 + 1e-6));
  const m = /(\d{1,2})\s*(?::\d{2}|시|~|-|$)/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  if (/오후|pm/i.test(s) && h < 12) h += 12;
  if (/오전|am/i.test(s) && h === 12) h = 0;
  return h < 24 ? pad(h) : null;
}

/** A barcode a spreadsheet turned into "8.80123E+12" has lost its digits, so it is no use. */
const cleanCode = (s: string | undefined) => {
  const v = (s ?? '').replace(/^['=]+|["\s]/g, '').replace(/\.0+$/, '');
  return v && !/^\d(\.\d+)?e\+\d+$/i.test(v) ? v.slice(0, 64) : undefined;
};
const TOTAL = /^(합계|소계|총계|총합계|계|total|subtotal|sum|итого|jami)$/i;

/** The sales in the file; `day` is used when it has no date column. */
export function readSales(
  rows: string[][],
  header: number,
  c: Columns,
  day: string,
): { sales: FileSale[]; skipped: number } {
  const sales: FileSale[] = [];
  let skipped = 0;
  let last: { day: string; hour: string | null } | null = null;
  const at = (r: string[], f: Field) => (c[f] >= 0 ? r[c[f]] : undefined);
  for (const r of rows.slice(header + 1)) {
    if (r.some((x) => TOTAL.test(x.replace(/\s/g, '')))) continue;
    // A report with the date once per group leaves the cells under it empty.
    const own = toDay(at(r, 'day'));
    if (own) last = own;
    const when = c.day < 0 ? { day, hour: null } : at(r, 'day') ? own : last;
    const barcode = cleanCode(at(r, 'barcode'));
    const code = cleanCode(at(r, 'code'));
    const name = at(r, 'name')?.trim().slice(0, 200) || undefined;
    const quantity = toNumber(at(r, 'quantity'));
    if (!barcode && !code && !name) continue;
    if (!when || quantity === null || !Number.isInteger(quantity)) {
      skipped++;
      continue;
    }
    if (quantity === 0) continue;
    const price = toNumber(at(r, 'price'));
    const amount = toNumber(at(r, 'amount')) ?? (price === null ? null : price * quantity);
    sales.push({
      day: when.day,
      hour: (c.time >= 0 ? toHour(at(r, 'time')) : null) ?? when.hour,
      ...(barcode ? { barcode } : {}),
      ...(code ? { code } : {}),
      ...(name ? { name } : {}),
      quantity,
      amount: amount === null ? null : Math.round(amount),
    });
  }
  return { sales, skipped };
}

export interface CheckItem {
  productId: string | null;
  name?: string;
  unitsPerScan?: number;
  reason?: 'unknown' | 'several';
}
export interface CheckDay {
  day: string;
  parts: number;
  productIds: string[];
  importedAt: string | null;
  otherUnits: number;
  appUnits: number;
}
export interface PosCheck {
  today: string;
  items: CheckItem[];
  days: CheckDay[];
}

const itemKey = (s: FileSale) => JSON.stringify([s.barcode, s.code, s.name]);

/** What to ask the server: each different item once, and each day once. */
export function toCheck(sales: FileSale[]) {
  const items = new Map<string, { barcode?: string; code?: string; name?: string }>();
  for (const s of sales)
    items.set(itemKey(s), {
      ...(s.barcode ? { barcode: s.barcode } : {}),
      ...(s.code ? { code: s.code } : {}),
      ...(s.name ? { name: s.name } : {}),
    });
  return { items: [...items.values()], days: [...new Set(sales.map((s) => s.day))].sort() };
}

export interface OutLine {
  productId: string;
  quantity: number;
  unitPrice?: number;
  soldAt: string;
}
export interface LeftOut {
  label: string;
  quantity: number;
  amount: number;
  reason: 'unknown' | 'several' | 'returned';
}
export interface DayPlan {
  day: string;
  /** new: record it. rest: some of it is in, this is what was left out then. in: all in. today:
   *  not over yet. */
  state: 'new' | 'rest' | 'in' | 'today' | 'nothing';
  key: string;
  lines: OutLine[];
  units: number;
  total: number;
  /** Units with no money in the file: they count at the store's own price. */
  unpriced: number;
  left: LeftOut[];
  /** Sold that day, recorded another way: perhaps the same sales. */
  otherUnits: number;
  /** Sold in HayPay, which the till never saw. */
  appUnits: number;
}

/** One line, or two when the money does not divide by the units, so the total stays exact. */
function priced(
  productId: string,
  soldAt: string,
  quantity: number,
  amount: number | null,
): OutLine[] {
  if (amount === null || amount < 0) return [{ productId, quantity, soldAt }];
  const low = Math.floor(amount / quantity);
  const over = amount - low * quantity;
  return [
    ...(quantity - over > 0
      ? [{ productId, quantity: quantity - over, unitPrice: low, soldAt }]
      : []),
    ...(over > 0 ? [{ productId, quantity: over, unitPrice: low + 1, soldAt }] : []),
  ];
}

/** What to record for each day. Nothing in here is recorded until the person says so. */
export function planDays(sales: FileSale[], check: PosCheck): DayPlan[] {
  const { items, days } = toCheck(sales);
  const found = new Map(
    items.map((i, n) => [JSON.stringify([i.barcode, i.code, i.name]), check.items[n]]),
  );
  return days.map((day) => {
    const was = check.days.find((d) => d.day === day);
    const already = new Set(was?.productIds ?? []);
    const left = new Map<string, LeftOut>();
    const leave = (
      label: string,
      s: { quantity: number; amount: number | null },
      reason: LeftOut['reason'],
    ) => {
      const l = left.get(label) ?? { label, quantity: 0, amount: 0, reason };
      left.set(label, {
        ...l,
        quantity: l.quantity + s.quantity,
        amount: l.amount + (s.amount ?? 0),
      });
    };
    type Hour = { quantity: number; amount: number | null };
    const products = new Map<string, { name: string; hours: Map<string, Hour> }>();
    let known = 0;
    for (const s of sales) {
      if (s.day !== day) continue;
      const hit = found.get(itemKey(s));
      if (!hit?.productId) {
        leave(s.name ?? s.barcode ?? s.code ?? '', s, hit?.reason ?? 'unknown');
        continue;
      }
      known++;
      if (already.has(hit.productId)) continue;
      const p = products.get(hit.productId) ?? {
        name: hit.name ?? '',
        hours: new Map<string, Hour>(),
      };
      products.set(hit.productId, p);
      const h = p.hours.get(s.hour ?? '');
      const quantity = s.quantity * (hit.unitsPerScan ?? 1);
      p.hours.set(s.hour ?? '', {
        quantity: (h?.quantity ?? 0) + quantity,
        amount: h
          ? h.amount === null || s.amount === null
            ? null
            : h.amount + s.amount
          : s.amount,
      });
    }
    const lines: OutLine[] = [];
    let unpriced = 0;
    for (const [productId, p] of products) {
      // A return comes off the same item's sales that day, whatever the hour.
      const hours = [...p.hours.entries()];
      const mixed = hours.some(([, h]) => h.quantity <= 0 || (h.amount ?? 0) < 0);
      const sum = hours.reduce<Hour>(
        (a, [, h]) => ({
          quantity: a.quantity + h.quantity,
          amount: a.amount === null || h.amount === null ? null : a.amount + h.amount,
        }),
        { quantity: 0, amount: 0 },
      );
      if (sum.quantity <= 0) {
        leave(p.name, sum, 'returned');
        continue;
      }
      for (const [hour, h] of mixed ? ([['', sum]] as [string, Hour][]) : hours) {
        const made = priced(productId, hour ? `${day} ${hour}:00` : day, h.quantity, h.amount);
        if (made[0]?.unitPrice === undefined) unpriced += h.quantity;
        lines.push(...made);
      }
    }
    const next = (was?.parts ?? 0) + 1;
    return {
      day,
      state:
        day >= check.today
          ? 'today'
          : lines.length
            ? already.size
              ? 'rest'
              : 'new'
            : known && already.size
              ? 'in'
              : 'nothing',
      key: next > 1 ? `pos-${day}-${next}` : `pos-${day}`,
      lines,
      units: lines.reduce((n, l) => n + l.quantity, 0),
      total: lines.reduce((n, l) => n + l.quantity * (l.unitPrice ?? 0), 0),
      unpriced,
      left: [...left.values()].sort((a, b) => b.amount - a.amount),
      otherUnits: was?.otherUnits ?? 0,
      appUnits: was?.appUnits ?? 0,
    };
  });
}

/** At most this many lines are recorded at once; one item's lines stay together. */
export const PER_CALL = 250;
export function batches(plan: DayPlan): { key: string; lines: OutLine[] }[] {
  const out: OutLine[][] = [];
  const groups = new Map<string, OutLine[]>();
  for (const l of plan.lines) groups.set(l.productId, [...(groups.get(l.productId) ?? []), l]);
  for (const g of groups.values()) {
    const last = out.at(-1);
    if (last && last.length + g.length <= PER_CALL) last.push(...g);
    else out.push([...g]);
  }
  const m = /^(pos-\d{4}-\d{2}-\d{2})(?:-(\d+))?$/.exec(plan.key)!;
  const first = Number(m[2] ?? 1);
  return out.map((lines, i) => ({ key: first + i > 1 ? `${m[1]}-${first + i}` : m[1]!, lines }));
}
