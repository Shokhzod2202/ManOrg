import { describe, expect, it } from 'vitest';
import { matchesSearch } from './search';

describe('stock and product search (decided 2026-12-10)', () => {
  const name = ["(RS) Go'shtli Non 1 kg", 'RS-12'];
  it('forgives the phone keyboard', () => {
    for (const q of [
      'go’shtli',
      'Goʻshtli',
      'goshtli non',
      'non goshtli',
      '1kg',
      'rs-12',
      'rs12',
      '',
    ])
      expect(matchesSearch(q, name)).toBe(true);
  });
  it('still needs every word', () => {
    expect(matchesSearch('beef', name)).toBe(false);
    expect(matchesSearch('non beef', name)).toBe(false);
  });
});
