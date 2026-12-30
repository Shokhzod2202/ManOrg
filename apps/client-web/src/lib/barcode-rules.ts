/**
 * What a read barcode means and when it counts. Pure rules with no camera or page in them, shared by
 * this website and the HayPay phone app (apps/haypay).
 */

/**
 * The code to look up, or null when the read is not worth taking. GS1 codes name the item by its
 * GTIN: DataBar and GS1 DataMatrix/QR as (01) and 14 digits, ITF-14 as 14 digits. A GTIN-14 that
 * starts with 0 is the pack's own EAN-13/UPC, so the product is found by its usual barcode.
 */
export function settle(text: string, format: string | null | undefined): string | null {
  const value = text.trim();
  if (!value) return null;
  const kind = (format ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const gtin14 = (g: string) => (validGtin(g) ? (g.startsWith('0') ? g.slice(1) : g) : null);
  const ai = /^\(01\)(\d{14})/.exec(value);
  if (ai?.[1]) return gtin14(ai[1]);
  if (kind.startsWith('databar')) {
    const raw = /^01(\d{14})/.exec(value);
    return raw?.[1] ? gtin14(raw[1]) : null;
  }
  if (kind === 'itf' || kind === 'itf14') return /^\d{14}$/.test(value) ? gtin14(value) : null;
  if (['ean13', 'ean8', 'upca'].includes(kind)) return validGtin(value) ? value : null;
  return value;
}

/**
 * True when a shop barcode's last digit matches the rest (EAN-13, EAN-8, UPC-A). A misread
 * almost never passes, so a wrong number is not looked up (owner, 2026-12-07: a pack read as
 * 647149845132).
 */
export function validGtin(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop() as number;
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** Whether a code the phone's own reader found is worth taking. */
export function plausible(format: string | undefined, value: string): boolean {
  return settle(value, format) !== null;
}

/**
 * Decided 2026-12-12 (owner: "keep scanning after a little delay like real barcode scanners"):
 * the Scan tab reads item after item with no tap in between, the way a shop scanner in
 * continuous mode does.
 *
 * - After a code is taken, nothing is read for COOLDOWN_MS, so the beep and the green frame are
 *   seen and the hand can move to the next item.
 * - The same code is ignored while it stays in front of the camera: it counts again only once it
 *   has not been seen for REPEAT_MS (every read of it starts that time again). A second unit of
 *   the same item is scanned after taking the first away, or added with + in the basket.
 */
export const COOLDOWN_MS = 800;
export const REPEAT_MS = 2000;

/**
 * One key per item: a shop barcode written with or without a leading 0 (UPC-A read as EAN-13,
 * 711844120013 or 0711844120013) is the same item, so it is never counted twice.
 */
export function itemKey(code: string): string {
  return /^\d{8,14}$/.test(code) && validGtin(code) ? code.replace(/^0+/, '') : code;
}

/**
 * A code counts once it was read the same way twice in a row (within this time): one stray
 * misread is never taken, even one that passes the check digit. Costs one read (about 0.04 s).
 */
export const CONFIRM_MS = 1000;

export function confirmed(
  seen: { code: string; at: number } | null,
  code: string,
  now: number,
): boolean {
  return Boolean(seen && itemKey(seen.code) === itemKey(code) && now - seen.at < CONFIRM_MS);
}

/*
 * Decided 2026-12-10 (owner: faster scanning) a shop barcode with a correct check digit was taken
 * on one read. Replaced 2026-12-19 (owner): a blurry pack was read as 9150491941670, a wrong
 * number that still passes the check digit (about one misread in ten does), and the shopper saw
 * "not in this store's list". Every code now needs two matching reads (confirmed above), which
 * costs one more read, well under a tenth of a second.
 */

/** The same item, still in front of the camera (last seen less than REPEAT_MS ago). */
export function isRepeat(
  last: { code: string; at: number } | null,
  code: string,
  now: number,
): boolean {
  return Boolean(last && itemKey(last.code) === itemKey(code) && now - last.at < REPEAT_MS);
}

/**
 * Decided 2026-12-19 (owner: a pack with barcode 4870259190052 was read again and again as
 * 9150491941670, its bars read backwards with blur). A blurry frame can give the same wrong number
 * many times in a row, so two matching reads are not enough. A code the store does not have is
 * therefore held while the camera keeps reading: if the real item's code comes in meanwhile, that
 * is taken and the wrong one is forgotten. The unknown code is taken only when it is still read,
 * the same, after UNSURE_MS.
 */
export const UNSURE_MS = 1200;
/** Held this long without being read again, an unknown code is dropped (the item moved away). */
export const UNSURE_GONE_MS = 700;

export interface Doubt {
  code: string;
  first: number;
  last: number;
}

/**
 * What to do with a confirmed read. `known`: whether the store has the code (undefined when the
 * page cannot tell, which takes it at once, as before).
 */
export function weigh(
  doubt: Doubt | null,
  code: string,
  known: boolean | undefined,
  now: number,
): { take: boolean; doubt: Doubt | null } {
  if (known !== false) return { take: true, doubt: null };
  const same =
    doubt !== null && itemKey(doubt.code) === itemKey(code) && now - doubt.last < UNSURE_GONE_MS;
  const d: Doubt = same ? { ...doubt, last: now } : { code, first: now, last: now };
  if (now - d.first >= UNSURE_MS) return { take: true, doubt: null };
  return { take: false, doubt: d };
}

/** A held code not read again for UNSURE_GONE_MS is dropped. */
export function stale(doubt: Doubt | null, now: number): boolean {
  return doubt !== null && now - doubt.last >= UNSURE_GONE_MS;
}
