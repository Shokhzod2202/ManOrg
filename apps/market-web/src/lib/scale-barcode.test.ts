import { describe, expect, it } from 'vitest';
import { barcodeToSave, parseScaleBarcode, scaleItemBarcodes, validEan13 } from './scale-barcode';

describe('scale labels (decided 2026-12-09)', () => {
  it('reads item 0007 and the price from the owner’s beef label', () => {
    expect(parseScaleBarcode('2000070119006')).toEqual({ itemCode: '0007', price: 11900 });
  });
  it('reads a price of 100,000 won or more (six digits)', () => {
    expect(parseScaleBarcode('2000071200000')).toEqual({ itemCode: '0007', price: 120000 });
  });
  it('matches the item code with or without leading zeros', () => {
    expect(scaleItemBarcodes('2000070119006')).toEqual(['7', '07', '007', '0007', '00007']);
    expect(scaleItemBarcodes('8801234567893')).toEqual([]);
  });
  it('leaves ordinary barcodes and bad check digits alone', () => {
    expect(validEan13('8801234567893')).toBe(true);
    expect(parseScaleBarcode('8801234567893')).toBeNull();
    expect(parseScaleBarcode('2000070119007')).toBeNull();
    expect(parseScaleBarcode('0007')).toBeNull();
  });
  it('saves a scale label as its item code, as the POS does', () => {
    expect(barcodeToSave(' 2000070119006 ')).toBe('0007');
    expect(barcodeToSave('8801234567893')).toBe('8801234567893');
  });
});
