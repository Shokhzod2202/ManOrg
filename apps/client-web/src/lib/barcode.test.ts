import { describe, expect, it } from 'vitest';
import {
  COOLDOWN_MS,
  fitScale,
  FORMATS,
  itemKey,
  frameInPicture,
  isRepeat,
  REPEAT_MS,
  confirmed,
  CONFIRM_MS,
  plausible,
  trustedAtOnce,
  validGtin,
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

describe('trustedAtOnce (decided 2026-12-10: faster scanning)', () => {
  it('takes a shop barcode with a correct check digit at once; others need a second read', () => {
    expect(trustedAtOnce('4607109845172')).toBe(true);
    expect(trustedAtOnce('2000070119006')).toBe(true); // a scale label
    expect(trustedAtOnce('96385074')).toBe(true);
    expect(trustedAtOnce('4607109845132')).toBe(false); // one digit wrong
    expect(trustedAtOnce('HP1.abc')).toBe(false); // a pass QR
    expect(trustedAtOnce('ABC-123')).toBe(false); // Code 128
  });
});

describe('continuous scanning (decided 2026-12-12: like a shop scanner)', () => {
  it('pauses briefly after a read, shorter than the same item is ignored', () => {
    expect(COOLDOWN_MS).toBeGreaterThanOrEqual(500);
    expect(COOLDOWN_MS).toBeLessThan(REPEAT_MS);
  });

  it('treats UPC-A read with or without a leading 0 as one item', () => {
    expect(itemKey('0711844120013')).toBe(itemKey('711844120013'));
    expect(isRepeat({ code: '711844120013', at: 1000 }, '0711844120013', 1500)).toBe(true);
    expect(confirmed({ code: '0711844120013', at: 1000 }, '711844120013', 1066)).toBe(true);
    // Different items, and codes without a valid check digit, stay apart.
    expect(itemKey('8801234567893')).not.toBe(itemKey('0711844120013'));
    expect(itemKey('0007')).toBe('0007');
    expect(itemKey('0711844120014')).toBe('0711844120014');
  });
});
