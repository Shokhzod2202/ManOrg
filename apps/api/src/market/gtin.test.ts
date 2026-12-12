import { describe, expect, it } from 'vitest';
import { barcodeForms, upcAToE, upcEToA, validGtin } from './gtin';

describe('one barcode, every written form (decided 2026-12-12)', () => {
  it('finds a UPC-A item read as EAN-13 with a 0 in front, and the other way round', () => {
    // The owner's screenshot: read as 0711844120013, saved as either form.
    expect(barcodeForms('0711844120013')).toEqual(
      expect.arrayContaining(['0711844120013', '711844120013', '00711844120013']),
    );
    expect(barcodeForms('711844120013')).toEqual(
      expect.arrayContaining(['711844120013', '0711844120013']),
    );
    expect(barcodeForms('0711844120013')[0]).toBe('0711844120013');
  });

  it('writes UPC-E short and long', () => {
    expect(upcEToA('04252614')).toBe('042100005264');
    expect(upcAToE('042100005264')).toBe('04252614');
    expect(barcodeForms('04252614')).toContain('042100005264');
    expect(barcodeForms('042100005264')).toContain('04252614');
    // A UPC-A code that cannot be written short has no UPC-E form.
    expect(upcAToE('711844120013')).toBeNull();
  });

  it('matches anything else only exactly', () => {
    expect(barcodeForms(' 0007 ')).toEqual(['0007']);
    expect(barcodeForms('ABC-123')).toEqual(['ABC-123']);
    // A wrong check digit is a misread, not another form of a real code.
    expect(barcodeForms('0711844120014')).toEqual(['0711844120014']);
    // Korean EAN-13 and scale labels keep their own form (plus the GTIN-14 one).
    expect(barcodeForms('8801234567893')).toEqual(['8801234567893', '08801234567893']);
  });

  it('checks the GS1 check digit', () => {
    expect(validGtin('0711844120013')).toBe(true);
    expect(validGtin('711844120013')).toBe(true);
    expect(validGtin('8801234567893')).toBe(true);
    expect(validGtin('8801234567890')).toBe(false);
    expect(validGtin('12345')).toBe(false);
  });
});
