import { describe, expect, it } from 'vitest';
import { shortWon } from './short-won';

describe('short money', () => {
  it('uses the units of each language', () => {
    expect(shortWon(1_094_000, 'en')).toBe('₩1.1M');
    expect(shortWon(512_000, 'en')).toBe('₩512K');
    expect(shortWon(11_090_000, 'ko')).toBe('₩1109만');
    expect(shortWon(123_000_000, 'ko')).toBe('₩1.2억');
    expect(shortWon(1_094_000, 'ru')).toBe('₩1,1 млн');
    expect(shortWon(512_000, 'uz')).toBe('₩512 ming');
  });
  it('leaves a small sum as it is, and keeps a minus', () => {
    expect(shortWon(0, 'en')).toBe('₩0');
    expect(shortWon(950, 'ko')).toBe('₩950');
    expect(shortWon(-25_000, 'ko')).toBe('-₩2.5만');
  });
});
