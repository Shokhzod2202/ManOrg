import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NATIVE_TEXTS } from './texts';

const STRING = String.raw`(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')`;
/** Every text this package and the API client show, read from the source. */
const keys = (() => {
  const out = new Set<string>();
  const dirs = [__dirname, join(__dirname, '../../app-core/src')];
  for (const dir of dirs)
    for (const name of readdirSync(dir)) {
      if (!/\.tsx?$/.test(name) || name.includes('.test.')) continue;
      const src = readFileSync(join(dir, name), 'utf8');
      for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|say)\(\s*` + STRING, 'g')))
        out.add((m[1] ?? m[2] ?? '').replace(/\\(['"])/g, '$1'));
    }
  return [...out];
})();
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('texts both phone apps share', () => {
  it('are in Korean, Uzbek and Russian, with the same {placeholders}', () => {
    expect(keys.length).toBeGreaterThan(20);
    expect(keys.filter((k) => !NATIVE_TEXTS[k])).toEqual([]);
    for (const [en, tr] of Object.entries(NATIVE_TEXTS))
      for (const l of ['ko', 'uz', 'ru'] as const) expect(holes(tr[l]), en).toEqual(holes(en));
  });
  it('has none left over', () => {
    expect(Object.keys(NATIVE_TEXTS).filter((k) => !keys.includes(k))).toEqual([]);
  });
});
