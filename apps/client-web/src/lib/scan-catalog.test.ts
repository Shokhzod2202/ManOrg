import { describe, expect, it } from 'vitest';
import { catalogOpen, indexCatalog, matchCode } from './scan-catalog';

describe('the store’s barcodes on the phone (decided 2026-12-12)', () => {
  const catalog = indexCatalog({
    items: [
      {
        productId: 'p1',
        name: 'Apples',
        pack: null,
        price: 6500,
        barcodes: [
          { code: '711844120013', unitsPerScan: 1 },
          { code: '8802000000019', unitsPerScan: 12 },
        ],
      },
      {
        productId: 'p2',
        name: 'Figs',
        pack: '500 g',
        price: null,
        barcodes: [{ code: '0007', unitsPerScan: 1 }],
      },
    ],
  });

  it('finds a UPC-A item however the camera wrote it', () => {
    expect(matchCode(catalog, '711844120013')?.name).toBe('Apples');
    expect(matchCode(catalog, '0711844120013')?.name).toBe('Apples');
    expect(matchCode(catalog, ' 0711844120013 ')?.productId).toBe('p1');
  });

  it('keeps how many units each barcode counts as, and items with no price', () => {
    expect(matchCode(catalog, '8802000000019')).toMatchObject({
      productId: 'p1',
      unitsPerScan: 12,
    });
    expect(matchCode(catalog, '0007')).toMatchObject({ name: 'Figs', price: null });
  });

  it('knows nothing of other codes, or before the catalog has loaded', () => {
    expect(matchCode(catalog, '007')).toBeNull();
    expect(matchCode(catalog, '0711844120014')).toBeNull();
    expect(matchCode(null, '711844120013')).toBeNull();
  });
});

describe('asking for the barcodes only when the store would give them (issue 146)', () => {
  it('asks at once for a client found inside', () => {
    expect(catalogOpen(true, null)).toBe(true);
    expect(catalogOpen(true, { canScan: false })).toBe(true);
  });

  it('waits for the store’s page, then follows it', () => {
    expect(catalogOpen(false, null)).toBe(false);
    expect(catalogOpen(false, { canScan: false })).toBe(false);
    expect(catalogOpen(false, { canScan: true })).toBe(true);
  });

  it('asks as before when the server does not say', () => {
    expect(catalogOpen(false, {})).toBe(true);
  });
});
