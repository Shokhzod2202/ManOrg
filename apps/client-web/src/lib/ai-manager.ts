/**
 * Owner, 2027-01-01: the AI manager a shopper talks to. What was typed is read here, the same way
 * in the website and the phone app; the answers themselves are the store's own data.
 */
import type { StorePage } from './types';

const HELLO = [
  'hi',
  'hello',
  'hey',
  'salom',
  'assalomu alaykum',
  'salom alaykum',
  'привет',
  'здравствуйте',
  'здравствуй',
  'добрый день',
  'салом',
  'ассалому алайкум',
  '안녕',
  '안녕하세요',
];
/** The start of the word, so its endings count too (скидки, скидка). */
const SALE = [
  'sale',
  'discount',
  'aksiya',
  'chegirma',
  'скидк',
  'акци',
  'распродаж',
  '할인',
  '세일',
];

export type Said =
  | { kind: 'hello' }
  | { kind: 'sale' }
  | { kind: 'code'; code: string }
  | { kind: 'ask'; q: string };

/** A greeting, "what is on sale", a barcode written out, or a question about a product. */
export function readSaid(text: string): Said {
  const q = text.trim().replace(/\s+/g, ' ');
  const code = q.replace(/[ -]/g, '');
  if (/^[0-9]{6,64}$/.test(code)) return { kind: 'code', code };
  const words = q
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, '')
    .trim();
  if (HELLO.includes(words)) return { kind: 'hello' };
  const each = words.split(' ');
  // Only a short line that is about sales itself: "sale rice" is still a question about rice.
  if (each.length <= 4 && each.some((w) => SALE.some((s) => w.startsWith(s)))) {
    const rest = each.filter((w) => !SALE.some((s) => w.startsWith(s)) && !SMALL.includes(w));
    if (!rest.length) return { kind: 'sale' };
  }
  return { kind: 'ask', q };
}
const SMALL = [
  'on',
  'what',
  'whats',
  'is',
  'any',
  'bormi',
  'qanday',
  'bor',
  'есть',
  'ли',
  'какие',
  'сейчас',
  '있어요',
  '상품',
  '뭐',
];

/** How a shopper reaches the store; only what the store gave. */
export function contactsOf(store: StorePage['store']): {
  phone: { text: string; href: string } | null;
  telegram: { text: string; href: string } | null;
} {
  const digits = (store.phone ?? '').replace(/[^\d+]/g, '');
  const name = store.telegram?.trim();
  return {
    phone: digits.length >= 3 ? { text: store.phone!.trim(), href: `tel:${digits}` } : null,
    telegram: name ? { text: `@${name}`, href: `https://t.me/${encodeURIComponent(name)}` } : null,
  };
}
