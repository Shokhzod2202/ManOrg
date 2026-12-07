import { describe, expect, it } from 'vitest';
import { nextQuery, safeNext } from './next-page';

describe('safeNext (decided 2026-12-07)', () => {
  it('keeps this app’s connect page', () => {
    expect(safeNext('/connect?to=abc-1&key=Zx_9-k&auto=1')).toBe(
      '/connect?to=abc-1&key=Zx_9-k&auto=1',
    );
  });
  it('drops anything else', () => {
    for (const bad of [
      null,
      '',
      '/app',
      '//evil.example/connect?x',
      'https://evil.example',
      '/connect?to=a b',
      '/connect?x=<script>',
    ])
      expect(safeNext(bad)).toBeNull();
  });
  it('builds the query for links', () => {
    expect(nextQuery('/connect?to=a&key=b')).toBe('?next=%2Fconnect%3Fto%3Da%26key%3Db');
    expect(nextQuery('/connect?to=a', '&')).toBe('&next=%2Fconnect%3Fto%3Da');
    expect(nextQuery(null)).toBe('');
  });
});
