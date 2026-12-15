import { describe, expect, it } from 'vitest';
import { ko } from './i18n/ko';
import { uz } from './i18n/uz';
import { setLocale, t } from './i18n';
import { scanConfirmCopy } from './scan-confirm';

const lots = [
  { quantity: 40, expiresOn: '2027-03-15', lotCode: null },
  { quantity: 25, expiresOn: '2027-04-15', lotCode: null },
  { quantity: 0, expiresOn: null, lotCode: null },
  { quantity: 9, expiresOn: '2027-03-15', lotCode: 'BOX' },
];

describe('Scan confirm copy', () => {
  it('uses the real on-hand numbers for each action', () => {
    setLocale('en');
    expect(
      t(
        scanConfirmCopy({ mode: 'receive', quantity: 12, expiresOn: '', onHand: 30, lots: [] }).key,
        scanConfirmCopy({ mode: 'receive', quantity: 12, expiresOn: '', onHand: 30, lots: [] })
          .vars,
      ),
    ).toBe('Stock in: adds 12 → stock goes from 30 to 42');
    expect(
      t(
        scanConfirmCopy({ mode: 'count', quantity: 1, expiresOn: '', onHand: 65, lots }).key,
        scanConfirmCopy({ mode: 'count', quantity: 1, expiresOn: '', onHand: 65, lots }).vars,
      ),
    ).toBe('Log Count: sets total stock to 1 (now 65)');
    expect(
      t(
        scanConfirmCopy({ mode: 'waste', quantity: 3, expiresOn: '', onHand: 30, lots: [] }).key,
        scanConfirmCopy({ mode: 'waste', quantity: 3, expiresOn: '', onHand: 30, lots: [] }).vars,
      ),
    ).toBe('Write off: removes 3 → stock goes from 30 to 27');
    expect(
      t(
        scanConfirmCopy({ mode: 'sale', quantity: 2, expiresOn: '', onHand: 30, lots: [] }).key,
        scanConfirmCopy({ mode: 'sale', quantity: 2, expiresOn: '', onHand: 30, lots: [] }).vars,
      ),
    ).toBe('Sold: removes 2 → stock goes from 30 to 28');
  });

  it('names the batch when a date is set, and ignores a lot code on the same day', () => {
    const count = scanConfirmCopy({
      mode: 'count',
      quantity: 1,
      expiresOn: '2027-03-15',
      onHand: 65,
      lots,
    });
    expect(count.vars).toMatchObject({
      expiresOn: '2027-03-15',
      before: 40,
      counted: 1,
      totalBefore: 65,
      totalAfter: 26,
    });
    const received = scanConfirmCopy({
      mode: 'receive',
      quantity: 12,
      expiresOn: '2027-03-15',
      onHand: 65,
      lots,
    });
    expect(received.vars).toMatchObject({ before: 40, after: 52, totalBefore: 65, totalAfter: 77 });
  });

  it('a write-off or sale larger than the shelf stops at 0', () => {
    expect(
      scanConfirmCopy({ mode: 'waste', quantity: 50, expiresOn: '', onHand: 30, lots: [] }).vars,
    ).toMatchObject({ before: 30, after: 0 });
    expect(
      scanConfirmCopy({ mode: 'sale', quantity: 50, expiresOn: '', onHand: 30, lots: [] }).vars,
    ).toMatchObject({ before: 30, after: 0 });
  });

  it('translates the four actions and keeps the numbers', () => {
    const samples = [
      scanConfirmCopy({ mode: 'receive', quantity: 12, expiresOn: '', onHand: 30, lots: [] }),
      scanConfirmCopy({ mode: 'count', quantity: 1, expiresOn: '', onHand: 65, lots }),
      scanConfirmCopy({ mode: 'waste', quantity: 3, expiresOn: '', onHand: 30, lots: [] }),
      scanConfirmCopy({ mode: 'sale', quantity: 2, expiresOn: '', onHand: 30, lots: [] }),
      scanConfirmCopy({
        mode: 'count',
        quantity: 1,
        expiresOn: '2027-03-15',
        onHand: 65,
        lots,
      }),
    ];
    for (const locale of ['ko', 'uz'] as const) {
      setLocale(locale);
      const dict = locale === 'ko' ? ko : uz;
      for (const sample of samples) {
        expect(sample.key in dict).toBe(true);
        const text = t(sample.key, sample.vars);
        expect(text).not.toBe(sample.key);
        for (const value of Object.values(sample.vars)) expect(text).toContain(String(value));
      }
    }
    setLocale('en');
  });
});
