/**
 * Decided 2026-12-10 (owner: "I can't even search my product"): product search that forgives how
 * people type on a phone. Letter case, accents, the apostrophe kind (Go'shtli, Go’shtli, Goʻshtli),
 * spaces (1kg finds 1 kg) and word order do not matter. Every word typed must be found.
 * The store app has the same rules in apps/market-web/src/lib/search.ts.
 */
const MARKS = /[̀-ͯ]/g;
const QUOTES = /['’‘ʻʼ`´]/g;
const OTHER = /[^\p{L}\p{N}]+/gu;

export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(MARKS, '')
    .toLowerCase()
    .replace(QUOTES, '')
    .replace(OTHER, ' ')
    .trim();
}

/** True when every word of `query` is in one of `fields` (spaces ignored). */
export function matchesSearch(query: string, fields: (string | null | undefined)[]): boolean {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = fields.filter(Boolean).map((f) => fold(f!));
  const joined = hay.join(' ');
  const compact = hay.map((h) => h.replace(/ /g, '')).join(' ');
  const whole = words.join('');
  if (compact.includes(whole)) return true;
  return words.every((w) => joined.includes(w) || compact.includes(w));
}
