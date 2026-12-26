import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ko } from './i18n/ko';
import { uz } from './i18n/uz';
import { ru } from './i18n/ru';
import { countKey, setLocale, t } from './i18n';
import { count } from './format';

const STRING = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')`;

/**
 * Every text the store app shows, read from the source: t('…'), mark('…') and posterCopy('…')
 * calls, and the "{n} word" / "{n} words" pairs of count(n, 'word').
 */
export function sourceKeys(): string[] {
  const keys = new Set<string>();
  const unq = (m: RegExpMatchArray) => (m[1] ?? m[2] ?? '').replace(/\\(['"])/g, '$1');
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !p.includes('/i18n/')) {
        const src = readFileSync(p, 'utf8');
        for (const m of src.matchAll(
          new RegExp(String.raw`\b(?:t|mark|posterCopy)\(\s*` + STRING, 'g'),
        ))
          keys.add(unq(m));
        for (const m of src.matchAll(
          new RegExp(String.raw`\bcount\([^,()]+(?:\([^()]*\))?[^,()]*,\s*` + STRING, 'g'),
        )) {
          const w = unq(m);
          keys.add(`{n} ${w}`);
          keys.add(`{n} ${w}s`);
        }
      }
    }
  };
  walk(join(__dirname, '..'));
  return [...keys].filter((k) => /[A-Za-z]/.test(k)).sort();
}

const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('languages (decided 2026-12-08)', () => {
  it('has Korean, Uzbek and Russian for every text on screen', () => {
    const keys = sourceKeys();
    expect(keys.length).toBeGreaterThan(500);
    expect(keys.filter((k) => !(k in ko))).toEqual([]);
    expect(keys.filter((k) => !(k in uz))).toEqual([]);
    // Decided 2026-12-15 (owner): Russian for the whole system.
    expect(keys.filter((k) => !(k in ru))).toEqual([]);
  });

  it('keeps the same {placeholders} in every translation', () => {
    for (const dict of [ko, uz, ru]) {
      for (const [en, tr] of Object.entries(dict)) expect(holes(tr), en).toEqual(holes(en));
    }
  });

  it('counts in Russian with its three forms (decided 2026-12-15)', () => {
    const keys = sourceKeys();
    const plurals = keys.filter((k) => /^\{n\} .+s$/.test(k) && keys.includes(k.slice(0, -1)));
    expect(plurals.filter((k) => !(`few: ${k}` in ru))).toEqual([]);
    setLocale('ru');
    expect(count(1, 'item')).toBe(ru['{n} item']!.replace('{n}', '1'));
    expect(count(21, 'item')).toBe(ru['{n} item']!.replace('{n}', '21'));
    expect(count(3, 'item')).toBe(ru['few: {n} items']!.replace('{n}', '3'));
    expect(count(5, 'item')).toBe(ru['{n} items']!.replace('{n}', '5'));
    setLocale('en');
  });

  it('translates, fills values and counts, falling back to English', () => {
    setLocale('ko');
    expect(t('Settings')).toBe(ko['Settings']);
    expect(count(3, 'item')).toBe(ko['{n} items']!.replace('{n}', '3'));
    setLocale('uz');
    expect(t('Not translated yet')).toBe('Not translated yet');
    setLocale('en');
    expect(count(1, 'item')).toBe('1 item');
    expect(t('Hi, {name}', { name: 'Mina' })).toBe('Hi, Mina');
  });

  it('uses singular stock label and 10-character password hint', () => {
    setLocale('en');
    expect(t(countKey(1, 'item in stock'), { n: '1' })).toBe('1 item in stock');
    expect(t(countKey(3, 'item in stock'), { n: '3' })).toBe('3 items in stock');
    expect(t('At least 10 characters.')).toBe('At least 10 characters.');
    for (const dict of [ko, uz, ru]) {
      expect(dict['{n} item in stock'], 'singular stock label').toBeDefined();
      expect(dict['At least 10 characters.'], 'password hint').toBeDefined();
    }
    setLocale('ru');
    expect(count(1, 'item in stock')).toBe(ru['{n} item in stock']!.replace('{n}', '1'));
    expect(count(3, 'item in stock')).toBe(ru['few: {n} items in stock']!.replace('{n}', '3'));
    setLocale('en');
  });
});
