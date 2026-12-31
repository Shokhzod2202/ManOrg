import { describe, expect, it } from 'vitest';
import { suggestCredit } from './credit-suggestion';

const at = (day: string, amount: number) => ({ day: `2026-12-${day}`, amount });

describe('a suggested credit limit', () => {
  it('is what was owed and paid back, plus a usual delivery, rounded up', () => {
    const s = suggestCredit({
      opening: 0,
      deliveries: [at('01', 100_000), at('03', 120_000), at('10', 90_000)],
      payments: [at('05', 100_000), at('06', 120_000), at('20', 90_000)],
    });
    expect(s).toEqual({
      days: 90,
      paidBack: 220_000,
      usualDelivery: 100_000,
      suggested: 320_000,
    });
  });
  it('never grows with a debt that was not paid back', () => {
    const s = suggestCredit({
      opening: 0,
      deliveries: [at('01', 50_000), at('02', 900_000), at('03', 900_000)],
      payments: [at('04', 20_000), at('05', 20_000), at('06', 10_000)],
    });
    expect(s.paidBack).toBe(50_000);
  });
  it('suggests nothing for a store that never paid all of what it owed', () => {
    const s = suggestCredit({
      opening: 0,
      deliveries: [at('01', 500_000), at('02', 500_000), at('03', 500_000)],
      payments: [at('04', 20_000), at('05', 20_000), at('06', 10_000)],
    });
    expect(s).toMatchObject({ paidBack: 0, suggested: null });
  });
  it('is one usual delivery for a store that pays on the spot', () => {
    const three = [at('01', 41_000), at('02', 43_000), at('03', 48_000)];
    expect(suggestCredit({ opening: 0, deliveries: three, payments: three })).toMatchObject({
      paidBack: 0,
      suggested: 50_000,
    });
  });
  it('counts what was owed before the first day once it was paid', () => {
    const paid = [at('02', 200_000), at('08', 60_000), at('09', 1_000)];
    const deliveries = [at('05', 20_000), at('06', 20_000), at('07', 20_000)];
    expect(suggestCredit({ opening: 200_000, deliveries, payments: paid }).paidBack).toBe(200_000);
  });
  it('says nothing with too little to go by', () => {
    const two = [at('01', 1), at('02', 1)];
    const three = [...two, at('03', 1)];
    expect(suggestCredit({ opening: 0, deliveries: two, payments: three }).suggested).toBeNull();
    expect(suggestCredit({ opening: 0, deliveries: three, payments: two }).suggested).toBeNull();
  });
});
