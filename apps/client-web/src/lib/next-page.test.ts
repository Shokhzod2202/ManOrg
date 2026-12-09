import { describe, expect, it } from 'vitest';
import { nextQuery, safeNext } from './next-page';

describe('after sign-in (join links)', () => {
  it('only goes to a page of this app', () => {
    expect(safeNext('/join/abc/def?src=qr')).toBe('/join/abc/def?src=qr');
    expect(safeNext('//evil.example')).toBeNull();
    expect(safeNext('https://evil.example')).toBeNull();
    expect(safeNext('/\\evil.example')).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
  it('carries the page in the query', () => {
    expect(nextQuery('/join/a/b?src=qr')).toBe('?next=%2Fjoin%2Fa%2Fb%3Fsrc%3Dqr');
    expect(nextQuery(null)).toBe('');
  });
});
