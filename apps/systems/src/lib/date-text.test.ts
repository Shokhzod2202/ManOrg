import { describe, expect, it } from 'vitest';
import { dateTyped, fromPicker, toPicker } from './date-text';

const type = (keys: string) => [...keys].reduce((was, k) => dateTyped(was + k, was), '');

describe('a date typed on a number pad', () => {
  it('puts the dashes in by itself', () => {
    expect(type('202')).toBe('202');
    expect(type('20261231')).toBe('2026-12-31');
    expect(type('202612319')).toBe('2026-12-31');
    expect(dateTyped('2026.12.31', '')).toBe('2026-12-31');
  });
  it('can be deleted all the way', () => {
    let v = '2026-12-31';
    for (let i = 0; i < 12 && v; i += 1) {
      const next = dateTyped(v.slice(0, -1), v);
      expect(next.length).toBeLessThan(v.length);
      v = next;
    }
    expect(v).toBe('');
  });
  it('gives the calendar the same day back', () => {
    expect(fromPicker(toPicker('2026-12-31'))).toBe('2026-12-31');
    expect(fromPicker(toPicker('2027-03-01'))).toBe('2027-03-01');
  });
});
