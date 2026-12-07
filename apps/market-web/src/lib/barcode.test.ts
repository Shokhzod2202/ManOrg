import { describe, expect, it } from 'vitest';
import { FORMATS, isRepeat, REPEAT_MS } from './barcode';

describe('camera scanning (decided 2026-12-07)', () => {
  it('counts a code held in front of the camera once', () => {
    const last = { code: '8801234567893', at: 1000 };
    expect(isRepeat(last, '8801234567893', 1000 + REPEAT_MS - 1)).toBe(true);
    expect(isRepeat(last, '8801234567893', 1000 + REPEAT_MS)).toBe(false);
    expect(isRepeat(last, '4006381333931', 1001)).toBe(false);
    expect(isRepeat(null, '8801234567893', 1001)).toBe(false);
  });

  it('reads shop barcodes, box labels and QR codes', () => {
    for (const f of ['ean_13', 'ean_8', 'upc_a', 'code_128', 'qr_code'])
      expect(FORMATS).toContain(f);
  });
});
