import { describe, expect, it } from 'vitest';
import {
  fitScale,
  FORMATS,
  frameInPicture,
  isRepeat,
  REPEAT_MS,
  confirmed,
  CONFIRM_MS,
  plausible,
  validGtin,
  settle,
} from './barcode';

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

  it('maps the on-screen frame to the camera picture under a cropped (cover) view', () => {
    // 1280x720 picture in a 400x300 box: scaled by 300/720 (533 px wide), 66.7 px cut off each side.
    const box = frameInPicture(
      { width: 1280, height: 720 },
      { width: 400, height: 300 },
      { x: 48, y: 84, w: 304, h: 132 },
      0,
    );
    expect(box.x).toBeCloseTo((48 + 66.667) * 2.4, 0);
    expect(box.y).toBeCloseTo(84 * 2.4, 0);
    expect(box.w).toBeCloseTo(304 * 2.4, 0);
    expect(box.h).toBeCloseTo(132 * 2.4, 0);
  });

  it('keeps the margin inside the picture', () => {
    const box = frameInPicture(
      { width: 640, height: 480 },
      { width: 640, height: 480 },
      { x: 0, y: 0, w: 640, h: 480 },
    );
    expect(box).toEqual({ x: 0, y: 0, w: 640, h: 480 });
  });

  it('shrinks a large crop but never enlarges a small one', () => {
    expect(fitScale({ w: 1440, h: 400 }, 720)).toBe(0.5);
    expect(fitScale({ w: 300, h: 200 }, 720)).toBe(1);
  });
});

describe('only sure reads count', () => {
  it('checks the last digit of shop barcodes', () => {
    expect(validGtin('4607109845172')).toBe(true); // the pack in the owner's photo
    expect(validGtin('4006381333931')).toBe(true);
    expect(validGtin('036000291452')).toBe(true); // UPC-A
    expect(validGtin('96385074')).toBe(true); // EAN-8
    expect(validGtin('4607109845132')).toBe(false); // one digit wrong
    expect(validGtin('46071O9845172')).toBe(false);
    expect(validGtin('12345')).toBe(false);
  });

  it('checks shop barcodes from the phone reader, other kinds as they are', () => {
    expect(plausible('ean_13', '4607109845132')).toBe(false);
    expect(plausible('ean_13', '4607109845172')).toBe(true);
    expect(plausible('code_128', 'BOX-17')).toBe(true);
    expect(plausible('qr_code', '')).toBe(false);
  });

  it('takes a code once it was read the same way twice in a row', () => {
    expect(confirmed(null, '4607109845172', 1000)).toBe(false);
    expect(confirmed({ code: '647149845132', at: 1000 }, '4607109845172', 1066)).toBe(false);
    expect(confirmed({ code: '4607109845172', at: 1000 }, '4607109845172', 1066)).toBe(true);
    expect(confirmed({ code: '4607109845172', at: 1000 }, '4607109845172', 1000 + CONFIRM_MS)).toBe(
      false,
    );
  });
});

describe('settle (decided 2026-12-19: other shop barcode kinds)', () => {
  it('finds the item by GTIN and drops reads that cannot be right', () => {
    expect(settle('(01)04870259190052', 'DataBarOmni')).toBe('4870259190052');
    expect(settle('04870259190052', 'ITF')).toBe('4870259190052');
    expect(settle('04870259190053', 'ITF')).toBeNull();
    expect(settle('4870259190052', 'EAN13')).toBe('4870259190052');
    expect(settle('9150491941670', 'EAN13')).toBe('9150491941670'); // valid, so held as unknown
    expect(plausible('ean_13', '4870259190053')).toBe(false);
  });
});
