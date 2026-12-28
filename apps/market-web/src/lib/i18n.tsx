'use client';

import { Fragment, type ReactNode, useEffect, useSyncExternalStore } from 'react';
import { ko } from './i18n/ko';
import { uz } from './i18n/uz';
import { ru } from './i18n/ru';

/**
 * Decided 2026-12-08 (owner): the store app speaks English, Korean and Uzbek, like the Bakery
 * app. The English text is the key, so a string without a translation shows in English rather
 * than as a code. `{name}` marks a value filled in at run time. The choice is saved on the
 * account (`/me` locale), so it is the same in both apps.
 */
export type Locale = 'en' | 'ko' | 'uz' | 'ru';
export const LOCALES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'ko', label: '한국어' },
  { id: 'uz', label: 'Oʻzbekcha' },
  // Decided 2026-12-15 (owner): Russian for the whole system.
  { id: 'ru', label: 'Русский' },
];
const DICTS: Record<Locale, Record<string, string> | null> = { en: null, ko, uz, ru };
const KEY = 'haydar.store.locale';
const PICKED = 'haydar.store.locale.picked';
/** Intl locale for dates, times and numbers. */
export const INTL: Record<Locale, string> = {
  en: 'en-GB',
  ko: 'ko-KR',
  uz: 'uz-Latn-UZ',
  ru: 'ru-RU',
};

let current: Locale = 'en';
const listeners = new Set<() => void>();

export const isLocale = (v: unknown): v is Locale =>
  v === 'en' || v === 'ko' || v === 'uz' || v === 'ru';

export function getLocale(): Locale {
  return current;
}

/** The Intl locale for the chosen language: dates and times follow it. */
export function intl(): string {
  return INTL[current];
}

/** The language chosen in this browser, if any. */
export function storedLocale(): Locale | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}

export function setLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(KEY, locale);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  apply(locale);
}

/** Shows a language without saving it as this browser's choice. */
function apply(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  for (const l of listeners) l();
}

/** Marks that the language was chosen before signing in, so it is saved to the account then. */
export function markPicked(): void {
  try {
    window.sessionStorage.setItem(PICKED, '1');
  } catch {
    // Storage blocked: the account's language applies.
  }
}

/** Whether the language was chosen before signing in; reading it clears the mark. */
export function takePicked(): boolean {
  try {
    const v = window.sessionStorage.getItem(PICKED) === '1';
    window.sessionStorage.removeItem(PICKED);
    return v;
  } catch {
    return false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The same lookup as `t`, for a language chosen on one screen (the join poster) while the rest
 * of the app stays in the person's language. The English text is still the key.
 */
export function posterCopy(
  text: string,
  locale: Locale,
  vars?: Record<string, string | number | null | undefined>,
): string {
  const out = DICTS[locale]?.[text] ?? text;
  if (!vars) return out;
  return out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? '') : m));
}

/** Translates English text into the chosen language; `{key}` parts are filled from `vars`. */
export function t(
  text: string | null | undefined,
  vars?: Record<string, string | number | null | undefined>,
): string {
  if (text == null) return '';
  const out = DICTS[current]?.[text] ?? text;
  if (!vars) return out;
  // A missing value shows as nothing, as it did in the JSX before.
  return out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k] ?? '') : m));
}

/**
 * Decided 2026-12-15 (owner): Russian counts in three forms (1 товар, 2 товара, 5 товаров). The
 * Russian list keeps the "2-4" form under the key "few: {n} <word>s"; 21, 31… use the "{n} <word>"
 * form. Other languages keep one and many. `words` is for a plural that is not just an added s
 * ("item in stock", "items in stock").
 */
export function countKey(n: number, word: string, words = `${word}s`): string {
  const one = `{n} ${word}`;
  const many = `{n} ${words}`;
  if (current !== 'ru') return n === 1 ? one : many;
  const form = new Intl.PluralRules('ru-RU').select(n);
  if (form === 'one') return one;
  if (form === 'few' && `few: ${many}` in ru) return `few: ${many}`;
  return many;
}

/**
 * Decided 2026-12-08: a bottom-tab label. Tabs are narrow on phones, so a language may give a tab a
 * shorter word under the key "tab: <English>"; otherwise the usual translation shows.
 */
export function tabLabel(text: string): string {
  return DICTS[current]?.[`tab: ${text}`] ?? t(text);
}

export { mark } from './mark';

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, () => 'en' as Locale);
}

/**
 * Re-renders the screens in the new language. The first render is English, as on the server, so
 * the page hydrates cleanly; the stored choice applies right after.
 */
export function LocaleRoot({ children }: { children: ReactNode }) {
  const locale = useLocale();
  useEffect(() => {
    const stored = storedLocale();
    // Decided 2026-12-26 (owner): an order link opens in its Telegram group's language. A language
    // chosen here before wins, and the link's is not saved, so the group's can change later.
    const link = new URLSearchParams(window.location.search).get('lang');
    if (stored) setLocale(stored);
    else if (isLocale(link)) apply(link);
    else if (navigator.language.startsWith('ko')) setLocale('ko');
    else if (navigator.language.startsWith('uz')) setLocale('uz');
    else if (navigator.language.startsWith('ru')) setLocale('ru');
  }, []);
  return <Fragment key={locale}>{children}</Fragment>;
}

/** A compact language picker; `onChange` also saves it to the account when signed in. */
export function LanguagePicker({ onChange }: { onChange?: (l: Locale) => void }) {
  const locale = useLocale();
  return (
    <select
      style={{ width: 'auto' }}
      aria-label={t('Language')}
      value={locale}
      data-testid="language"
      onChange={(e) => {
        const l = e.target.value as Locale;
        setLocale(l);
        if (onChange) onChange(l);
        else markPicked();
      }}
    >
      {LOCALES.map((l) => (
        <option key={l.id} value={l.id}>
          {l.label}
        </option>
      ))}
    </select>
  );
}
