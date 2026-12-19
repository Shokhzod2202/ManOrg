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
  settle,
  stale,
  type Doubt,
  UNSURE_GONE_MS,
  UNSURE_MS,
  weigh,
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

describe('two matching reads (decided 2026-12-19)', () => {
  it('never takes one read, even a misread that passes the check digit', () => {
    // The owner's pack (4870…) read once as 9150491941670: a valid check digit, the wrong item.
    expect(validGtin('9150491941670')).toBe(true);
    expect(confirmed(null, '9150491941670', 1000)).toBe(false);
    expect(confirmed({ code: '9150491941670', at: 1000 }, '4870232190017', 1040)).toBe(false);
    expect(confirmed({ code: '4870232190017', at: 1000 }, '4870232190017', 1040)).toBe(true);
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

describe('other shop barcode kinds (decided 2026-12-19)', () => {
  it('finds the item by its GTIN in DataBar, ITF-14 and GS1 DataMatrix', () => {
    expect(settle('(01)04870259190052', 'DataBarOmni')).toBe('4870259190052');
    expect(settle('0104870259190052', 'DataBar')).toBe('4870259190052');
    expect(settle('(01)04870259190052(3103)000500', 'DataBarExp')).toBe('4870259190052');
    expect(settle('(01)04870259190052(17)271231', 'DataMatrix')).toBe('4870259190052');
    expect(settle('04870259190052', 'ITF')).toBe('4870259190052');
    expect(settle('14870259190059', 'itf')).toBe('14870259190059'); // a carton of them
  });
  it('drops reads that cannot be right', () => {
    expect(settle('04870259190053', 'ITF')).toBeNull(); // wrong check digit
    expect(settle('123456', 'ITF')).toBeNull(); // not ITF-14
    expect(settle('4870259190053', 'EAN-13')).toBeNull();
    expect(settle('4870259190053', 'ean_13')).toBeNull();
    expect(settle('', 'QRCode')).toBeNull();
    expect(settle('HP1.abc', 'QRCode')).toBe('HP1.abc');
    expect(plausible('itf', '14870259190059')).toBe(true);
  });
});

describe('an unknown code is held while reading goes on (decided 2026-12-19)', () => {
  it('the owner’s pack: the backwards misread never counts once the real code is read', () => {
    let doubt: Doubt | null = null;
    // 9150491941670 is 4870259190052 read backwards with blur; the store does not have it.
    for (const at of [0, 40, 80, 400, 800]) {
      const v = weigh(doubt, '9150491941670', false, at);
      expect(v.take).toBe(false);
      doubt = v.doubt;
    }
    // The real code comes in: taken at once.
    expect(weigh(doubt, '4870259190052', true, 840)).toEqual({ take: true, doubt: null });
  });
  it('an item the store really does not have is taken once it is read steadily for a moment', () => {
    let doubt: Doubt | null = null;
    let took = false;
    for (let at = 0; at <= UNSURE_MS + 40 && !took; at += 40) {
      const v = weigh(doubt, '4607109845172', false, at);
      took = v.take;
      doubt = v.doubt;
    }
    expect(took).toBe(true);
  });
  it('a held code not read again is dropped, and the time starts again', () => {
    const d = weigh(null, '4607109845172', false, 0).doubt;
    expect(stale(d, UNSURE_GONE_MS - 1)).toBe(false);
    expect(stale(d, UNSURE_GONE_MS)).toBe(true);
    expect(weigh(d, '4607109845172', false, UNSURE_GONE_MS + 600).take).toBe(false);
  });
  it('takes at once when the page cannot tell', () => {
    expect(weigh(null, 'HP1.abc', undefined, 0)).toEqual({ take: true, doubt: null });
  });
});
