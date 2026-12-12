/**
 * Decided 2026-12-12 (owner: a product in the system was sometimes "not sold in the app", then
 * found a moment later). One shop barcode can be read in more than one written form: a UPC-A
 * code (12 digits, e.g. 711844120013) is the same item as the EAN-13 code with a 0 in front
 * (0711844120013), and phone readers report either form, read to read. Products are saved under
 * one form only, so an exact match missed the other form.
 *
 * GS1 treats a GTIN written with or without leading zeros (GTIN-8, -12, -13, -14) as the same
 * number, and a UPC-E code (8 digits) as a short way to write a UPC-A code. This lists every
 * form a code may be saved under, so a lookup finds the item whichever form was read.
 */

/** True when the last digit is the GS1 check digit of the rest (GTIN-8, -12, -13, -14). */
export function validGtin(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop() as number;
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** The UPC-A code a UPC-E code stands for, or null when the code is not a valid UPC-E. */
export function upcEToA(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const s = code[0]!;
  const [d1, d2, d3, d4, d5, d6] = code.slice(1, 7);
  const c = code[7]!;
  let body: string;
  if (d6 === '0' || d6 === '1' || d6 === '2') body = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  else if (d6 === '3') body = `${d1}${d2}${d3}00000${d4}${d5}`;
  else if (d6 === '4') body = `${d1}${d2}${d3}${d4}00000${d5}`;
  else body = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  const a = `${s}${body}${c}`;
  return validGtin(a) ? a : null;
}

/** The UPC-E code for a UPC-A code that can be written short, or null. */
export function upcAToE(code: string): string | null {
  if (!/^[01]\d{11}$/.test(code) || !validGtin(code)) return null;
  const s = code[0]!;
  const m = code.slice(1, 6);
  const p = code.slice(6, 11);
  const c = code[11]!;
  let e: string | null = null;
  if (/^[012]$/.test(m[2]!) && m.slice(3) === '00' && p.slice(0, 2) === '00')
    e = `${m[0]}${m[1]}${p.slice(2)}${m[2]}`;
  else if (m.slice(3) === '00' && p.slice(0, 3) === '000') e = `${m.slice(0, 3)}${p.slice(3)}3`;
  else if (m[4] === '0' && p.slice(0, 4) === '0000') e = `${m.slice(0, 4)}${p[4]}4`;
  else if (p.slice(0, 4) === '0000' && /^[5-9]$/.test(p[4]!)) e = `${m}${p[4]}`;
  if (!e) return null;
  const short = `${s}${e}${c}`;
  return upcEToA(short) === code ? short : null;
}

/** The same GTIN written as 8, 12, 13 and 14 digits, where it fits. */
function padded(code: string): string[] {
  const core = code.replace(/^0+/, '') || '0';
  return [8, 12, 13, 14].filter((n) => core.length <= n).map((n) => core.padStart(n, '0'));
}

/**
 * Every form a scanned code may be saved under, the code as read first. Codes that are not a
 * valid shop barcode (own codes such as "0007", box labels, QR codes) only match exactly.
 */
export function barcodeForms(raw: string): string[] {
  const code = raw.trim();
  const out = new Set<string>([code]);
  const add = (gtin: string) => {
    for (const f of padded(gtin)) out.add(f);
    const a = gtin.replace(/^0+/, '').padStart(12, '0');
    const e = a.length === 12 ? upcAToE(a) : null;
    if (e) out.add(e);
  };
  const fromE = code.length === 8 ? upcEToA(code) : null;
  if (fromE) add(fromE);
  if (validGtin(code)) add(code);
  return [...out];
}
