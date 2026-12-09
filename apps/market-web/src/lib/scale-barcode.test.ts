import { describe, expect, it } from 'vitest';
import { barcodeToSave, parseScaleBarcode, validEan13 } from './scale-barcode';

describe('scale labels (decided 2026-12-09)', () => {
  it('reads the scale code and price from the owner’s beef label', () => {
    expect(parseScaleBarcode('2000070119006')).toEqual({ itemCode: '2000070', price: 11900 });
  });
  it('leaves ordinary barcodes and bad check digits alone', () => {
    expect(validEan13('8801234567893')).toBe(true);
    expect(parseScaleBarcode('8801234567893')).toBeNull();
    expect(parseScaleBarcode('2000070119007')).toBeNull();
    expect(parseScaleBarcode('2000070')).toBeNull();
  });
  it('saves a scale label as its scale code', () => {
    expect(barcodeToSave(' 2000070119006 ')).toBe('2000070');
    expect(barcodeToSave('8801234567893')).toBe('8801234567893');
  });
});
