import { describe, expect, it } from 'vitest';
import { setLocale } from '../i18n';
import { posterCopyFor } from './copy';
import { QR_MM, QUIET } from './layout';
import {
  pickPosterBonus,
  posterFileName,
  posterHost,
  posterQrText,
  qrMatrix,
  STORE_BOT,
} from './model';

const join = 'https://haydar.store/client/join/store-1/secret-token';

describe('join poster data', () => {
  it('uses the cheapest active offer that pays more than it costs', () => {
    expect(
      pickPosterBonus([
        { price: 20000, value: 22000, active: true },
        { price: 10000, value: 11000, active: true },
        { price: 5000, value: 5000, active: true },
        { price: 3000, value: 9000, active: false },
      ]),
    ).toEqual({ pay: 10000, get: 11000 });
    expect(pickPosterBonus([{ price: 10000, value: 9000, active: true }])).toBeNull();
    expect(pickPosterBonus([])).toBeNull();
  });

  it('encodes the join link with src=qr and shows only the host', () => {
    const text = posterQrText(join);
    expect(new URL(text).searchParams.get('src')).toBe('qr');
    expect(text.startsWith('https://haydar.store/client/join/store-1/secret-token')).toBe(true);
    expect(posterHost(join)).toBe('haydar.store');
    expect(posterQrText('https://haydar.store/client/join/s/t?ref=door')).toContain('ref=door');
    expect(posterQrText('https://haydar.store/client/join/s/t?ref=door')).toContain('src=qr');
  });

  it('keeps the join token out of the file name', () => {
    expect(posterFileName('Shohona Halal')).toBe('Shohona-Halal-join-poster.pdf');
    expect(posterFileName('쇼호나')).toBe('쇼호나-join-poster.pdf');
    expect(posterFileName('secret-token')).not.toContain('http');
    expect(posterFileName('   ')).toBe('store-join-poster.pdf');
  });

  it('draws a level-Q code with a 4-module quiet zone inside 170 mm', () => {
    const matrix = qrMatrix(posterQrText(join));
    expect(matrix.total).toBe(matrix.n + QUIET * 2);
    expect(QR_MM).toBe(170);
    expect(QUIET).toBe(4);
    expect(matrix.dark(0, 0)).toBe(true);
  });

  it('translates the poster in the chosen language, including the store bonus', () => {
    const bonus = { pay: 10000, get: 11000 };
    const en = posterCopyFor('en', bonus);
    expect(en.line1).toBe('Bank Transfers');
    expect(en.line2).toBe('& Coupons');
    expect(en.bonusPay).toBe('Bonus: pay ₩10,000,');
    expect(en.bonusGet).toBe('get ₩11,000');
    expect(en.alertChip).toContain(STORE_BOT);
    expect(posterCopyFor('en', null).bonusPay).toBeNull();

    const ko = posterCopyFor('ko', bonus);
    expect(ko.line1).toBe('계좌이체와');
    expect(ko.line2).toBe('쿠폰');
    expect(ko.bonusGet).toContain('₩11,000');
    expect(ko.scan).toBe('스캔하세요');

    const uz = posterCopyFor('uz', bonus);
    expect(uz.line1).toBe('O\u2018tkazmalar');
    expect(uz.line2).toBe('va kuponlar');
    expect(uz.fresh).toBe('★ YANGI');

    setLocale('en');
    expect(posterCopyFor('ko', null).kicker).toBe('고객을 위한');
  });
});
