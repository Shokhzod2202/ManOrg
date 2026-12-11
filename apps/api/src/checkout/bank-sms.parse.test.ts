import { describe, expect, it } from 'vitest';
import { classifyName, normalizeDepositor, parseBankMessage, type Bank } from './bank-sms.parse';

/**
 * Realistic deposit texts. Amounts use commas the way the bank apps print them, and names sit
 * where each bank puts the depositor. A withdrawal is not a deposit.
 */
const SAMPLES: Record<Bank, string> = {
  kb: `[Web발신]
[KB]12/11 14:23
123456**789
홍길동
입금 50,000
잔액 1,234,567`,
  shinhan: `[Web발신]
신한 12/11 14:23
110-***-456789
입금 50,000원
홍길동
잔액 2,345,678원`,
  woori: `[Web발신]
[우리은행] 12/11 14:23
1002-***-123456
입금 50,000원
홍길동
잔액 890,123원`,
  hana: `[Web발신]
[하나은행] 12/11 14:23
123-******-45678
홍길동
입금 50,000원
잔액 3,210,000원`,
  nh: `[Web발신]
[NH농협] 12/11 14:23
352-****-1234-56
홍길동
입금 50,000원
잔액 1,500,000원`,
  ibk: `[Web발신]
[IBK기업은행] 12/11 14:23
123-***-4567-890
입금 50,000원
홍길동
잔액 760,000원`,
  kakaobank: `카카오뱅크
홍길동님이 50,000원을 보냈습니다.`,
  toss: `토스뱅크
홍길동님이 50,000원을 보냈어요.`,
  other: `입금 12,000원
입금자: PARK MIN`,
};

describe('bank deposit parsers', () => {
  for (const [bank, text] of Object.entries(SAMPLES) as [Bank, string][]) {
    it(`reads ${bank}`, () => {
      const parsed = parseBankMessage(bank, text);
      if (bank === 'other') {
        expect(parsed).toEqual({ amount: 12000, depositor: 'PARK MIN' });
      } else {
        expect(parsed).toEqual({ amount: 50000, depositor: '홍길동' });
      }
    });
  }

  it('uses the generic fallback when the selected bank does not match the text', () => {
    expect(parseBankMessage('shinhan', SAMPLES.kb)).toEqual({
      amount: 50000,
      depositor: '홍길동',
    });
    expect(parseBankMessage('other', SAMPLES.toss)).toEqual({
      amount: 50000,
      depositor: '홍길동',
    });
  });

  it('reads a KB text that puts 전자금융입금 between the name and the amount', () => {
    const text = `[KB]12/11 14:23
123456**789
홍길동
전자금융입금
입금 50,000
잔액 1,234,567`;
    expect(parseBankMessage('kb', text)).toEqual({ amount: 50000, depositor: '홍길동' });
  });

  it('reads a one-line KB text and a Toss "보낸 분" text', () => {
    expect(
      parseBankMessage('kb', '[KB]12/11 14:23 123456**789 홍길동 입금 50,000 잔액 1,234,567'),
    ).toEqual({ amount: 50000, depositor: '홍길동' });
    expect(parseBankMessage('toss', '[토스] 입금 50,000원\n보낸 분: 홍길동')).toEqual({
      amount: 50000,
      depositor: '홍길동',
    });
  });

  it('does not treat a withdrawal as a deposit', () => {
    const text = `[KB]12/11 14:23
123456**789
홍길동
출금 10,000
잔액 1,000,000`;
    expect(parseBankMessage('kb', text)).toBeNull();
    expect(parseBankMessage('other', text)).toBeNull();
  });

  it('matches a name with spacing, a trailing 님 and different letter case', () => {
    expect(normalizeDepositor('Shokhzod Khaydarov')).toBe('SHOKHZODKHAYDAROV');
    expect(normalizeDepositor('SHOKHZOD, KHAYDAROV')).toBe('SHOKHZODKHAYDAROV');
    expect(normalizeDepositor('홍길동님')).toBe(normalizeDepositor('홍길동'));
    expect(normalizeDepositor('KIM  TEST')).toBe(normalizeDepositor('kim test'));
    expect(normalizeDepositor('홍길')).not.toBe(normalizeDepositor('홍길동'));
  });
});

describe('depositor name comparison', () => {
  it('calls a cut-off SMS a truncation and a shorter client name a partial', () => {
    expect(classifyName('SHOKHZODKHAYDA', 'Shokhzod Khaydarov')).toBe('truncated');
    expect(classifyName('SHOKHZOD KHAY', 'Shokhzod Khaydarov')).toBe('truncated');
    expect(classifyName('Shokhzod Khaydarov Murodjon Ugli', 'Shokhzod')).toBe('partial');
    expect(classifyName('SHOKHZOD KHAYDAROV MURODJON UGLI', 'Shokhzod Khaydarov')).toBe('partial');
    expect(classifyName('SHOKHZOD KHAYDAROV', 'Shokhzod Khaydarov')).toBe('exact');
    expect(classifyName('김철수', '홍길동')).toBeNull();
    expect(classifyName('SH', 'Shokhzod Khaydarov')).toBeNull();
  });
});
