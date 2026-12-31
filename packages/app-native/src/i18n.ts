import { useSyncExternalStore } from 'react';
import { app } from './setup';
import { NATIVE_TEXTS } from './texts';

/**
 * English, Korean, Uzbek and Russian. Each app gives its dictionaries: its website's own, plus the
 * few texts only the phone app has. The English text is the key, so a missing translation shows in English.
 */
export type Locale = 'en' | 'ko' | 'uz' | 'ru';
export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'ko', label: '한국어' },
  { id: 'uz', label: 'Oʻzbekcha' },
  { id: 'ru', label: 'Русский' },
];
type Dictionary = Record<string, string>;
export interface Dictionaries {
  ko: Dictionary;
  uz: Dictionary;
  ru: Dictionary;
}
/** The translation of an English text, or nothing: the app's own words first. */
function look(text: string): string | undefined {
  if (current === 'en') return undefined;
  return app().dictionaries[current][text] ?? NATIVE_TEXTS[text]?.[current];
}
const INTL: Record<Locale, string> = {
  en: 'en-GB',
  ko: 'ko-KR',
  uz: 'uz-Latn-UZ',
  ru: 'ru-RU',
};

let current: Locale = 'en';
const listeners = new Set<() => void>();

export const isLocale = (v: unknown): v is Locale =>
  v === 'en' || v === 'ko' || v === 'uz' || v === 'ru';
export const getLocale = (): Locale => current;
export const intl = (): string => INTL[current];

export function setLocale(l: Locale): void {
  if (l === current) return;
  current = l;
  for (const f of listeners) f();
}

export function onLocale(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}

export const useLocale = (): Locale => useSyncExternalStore(onLocale, getLocale, getLocale);

/** Translates English text into the chosen language; `{key}` parts are filled from `vars`. */
export function t(
  text: string | null | undefined,
  vars?: Record<string, string | number | null | undefined>,
): string {
  if (text == null) return '';
  const out = look(text) ?? text;
  if (!vars) return out;
  return out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? '') : m));
}

/** A bottom-tab label: a language may have a shorter word under the key "tab: <English>". */
export const tabLabel = (text: string): string => look(`tab: ${text}`) ?? t(text);

/**
 * Russian counts in three forms (1 товар, 2 товара, 5 товаров). Written out, because the phone's
 * JavaScript engine has no Intl.PluralRules.
 */
export function countKey(n: number, word: string, words = `${word}s`): string {
  const one = `{n} ${word}`;
  const many = `{n} ${words}`;
  if (current !== 'ru') return n === 1 ? one : many;
  const last = Math.abs(n) % 10;
  const teen = Math.abs(n) % 100;
  if (last === 1 && teen !== 11) return one;
  if (last >= 2 && last <= 4 && (teen < 12 || teen > 14)) return `few: ${many}`;
  return many;
}

/** "1 item", "3 items", in the chosen language. */
export function count(n: number, word: string): string {
  return t(countKey(n, word), { n });
}
