import { describe, expect, it } from 'vitest';
import { catalogVersion, pickCatalogPhotos, topCategoryNames } from './catalog-card';

describe('catalog link card', () => {
  it('versions from the latest change and ignores empty dates', () => {
    const early = new Date('2026-12-01T00:00:00.000Z');
    const late = new Date('2026-12-14T03:04:05.000Z');
    expect(catalogVersion([early, null, late, undefined])).toBe(String(late.getTime()));
    expect(catalogVersion([null, undefined])).toBe('0');
  });

  it('names the busiest categories, three at most, stably', () => {
    expect(
      topCategoryNames([
        { name: 'Bakaleya', count: 10 },
        { name: 'Amira Milk', count: 40 },
        { name: '  ', count: 99 },
        { name: 'Assorty Sweets', count: 40 },
        { name: 'Oils', count: 3 },
      ]),
    ).toEqual(['Amira Milk', 'Assorty Sweets', 'Bakaleya']);
  });

  it('puts promoted pictures first and skips one without a picture', () => {
    const pictured = [
      { id: 'c', imageUrl: 'c' },
      { id: 'a', imageUrl: 'a' },
      { id: 'b', imageUrl: 'b' },
    ];
    expect(pickCatalogPhotos(['missing', 'b', 'a', 'b'], pictured).map((p) => p.id)).toEqual([
      'b',
      'a',
      'c',
    ]);
    expect(pickCatalogPhotos(['a', 'b', 'c'], pictured, 2).map((p) => p.id)).toEqual(['a', 'b']);
  });
});
