import { describe, expect, it } from 'vitest';
import {
  dateTyped,
  fromPicker,
  parseTime,
  timeFromPicker,
  timeToPicker,
  timeTyped,
  toPicker,
} from './date-text';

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

describe('a time typed on a number pad', () => {
  it('puts the colon in by itself', () => {
    expect([...'1805'].reduce((was, k) => timeTyped(was + k, was), '')).toBe('18:05');
    expect(timeTyped('18.05', '')).toBe('18:05');
  });
  it('can be deleted all the way', () => {
    let v = '18:05';
    for (let i = 0; i < 6 && v; i += 1) v = timeTyped(v.slice(0, -1), v);
    expect(v).toBe('');
  });
  it('is only a time when it is whole and real', () => {
    expect(parseTime('18:05')).toBe('18:05');
    for (const bad of ['', '18:', '24:00', '09:60', '9:05']) expect(parseTime(bad), bad).toBeNull();
  });
  it('gives the clock the same time back', () => {
    expect(timeFromPicker(timeToPicker('00:07'))).toBe('00:07');
  });
});
