import { describe, expect, it } from 'vitest';
import { indexCatalog, knownCode } from './scan-catalog';

describe('knownCode (decided 2026-12-19)', () => {
  const catalog = indexCatalog({
    items: [
      {
        productId: 'p1',
        name: 'Qurt spicy',
        pack: null,
        price: 2000,
        barcodes: [{ code: '4870259190052', unitsPerScan: 1 }],
      },
    ],
  });
  it('knows the store’s codes and says which ones it does not have', () => {
    expect(knownCode(catalog, '4870259190052')).toBe(true);
    expect(knownCode(catalog, '9150491941670')).toBe(false);
  });
  it('cannot tell without a catalog, for a weighed item’s label, or for a QR code', () => {
    expect(knownCode(null, '9150491941670')).toBeUndefined();
    expect(knownCode(new Map(), '9150491941670')).toBeUndefined();
    expect(knownCode(catalog, '2000070119006')).toBeUndefined();
    expect(knownCode(catalog, 'HP1.abc')).toBeUndefined();
  });
});
