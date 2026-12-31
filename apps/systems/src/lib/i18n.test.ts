import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { count, setLocale, t } from '../../../../packages/app-native/src/i18n';
import { type AppSetup, setUpApp } from '../../../../packages/app-native/src/setup';
import { DICTS } from './dictionaries';
import { OWN_TEXTS } from './own-texts';

const STRING = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')`;

/** Every text the app shows, read from the source. */
function sourceKeys(l?: 'ru'): string[] {
  const keys = new Set<string>();
  const unq = (m: RegExpMatchArray) => (m[1] ?? m[2] ?? '').replace(/\\(['"])/g, '$1');
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(name) && !name.includes('.test.') && name !== 'own-texts.ts') {
        const src = readFileSync(p, 'utf8');
        for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|mark)\(\s*` + STRING, 'g')))
          keys.add(unq(m));
        // The branches of a choice: kind === 'a' ? t('…') is found above; words of count() here.
        for (const m of src.matchAll(new RegExp(String.raw`\bcount\([^,]+,\s*` + STRING, 'g'))) {
          keys.add(`{n} ${unq(m)}`);
          keys.add(`{n} ${unq(m)}s`);
          // Russian has a form of its own for 2 to 4.
          if (l === 'ru') keys.add(`few: {n} ${unq(m)}s`);
        }
      }
    }
  };
  walk(join(__dirname, '..'));
  walk(join(__dirname, '../../app'));
  return [...keys].filter((k) => /[A-Za-z]/.test(k)).sort();
}
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('languages', () => {
  setUpApp({ dictionaries: DICTS, colors: {} } as unknown as AppSetup);

  it('has Korean, Uzbek and Russian for every text on screen', () => {
    const keys = sourceKeys();
    expect(keys.length).toBeGreaterThan(150);
    for (const l of ['ko', 'uz', 'ru'] as const)
      expect(
        (l === 'ru' ? sourceKeys(l) : keys).filter((k) => !(k in DICTS[l])),
        l,
      ).toEqual([]);
  });

  it('keeps the same {placeholders} in the app’s own texts, and none is left over', () => {
    for (const [en, tr] of Object.entries(OWN_TEXTS))
      for (const l of ['ko', 'uz', 'ru'] as const) expect(holes(tr[l]), en).toEqual(holes(en));
    const keys = new Set(sourceKeys());
    expect(Object.keys(OWN_TEXTS).filter((k) => !keys.has(k.replace(/^tab: /, '')))).toEqual([]);
  });

  it('counts in Russian with three forms, without the phone’s own plural rules', () => {
    setLocale('ru');
    const ru = DICTS.ru;
    expect(count(1, 'item')).toBe(ru['{n} item']!.replace('{n}', '1'));
    expect(count(21, 'item')).toBe(ru['{n} item']!.replace('{n}', '21'));
    expect(count(3, 'item')).toBe(ru['few: {n} items']!.replace('{n}', '3'));
    expect(count(11, 'item')).toBe(ru['{n} items']!.replace('{n}', '11'));
    expect(count(5, 'item')).toBe(ru['{n} items']!.replace('{n}', '5'));
    setLocale('en');
    expect(count(1, 'item')).toBe('1 item');
    expect(t('Hi, {name}', { name: 'Mina' })).toBe('Hi, Mina');
  });
});
