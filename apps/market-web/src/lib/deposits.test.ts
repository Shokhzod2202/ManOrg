import { describe, expect, it } from 'vitest';
import { clampDay, depositStatus, isDeposit, shiftDay } from './deposits';

describe('Transfer History days (decided 2026-12-13, issue #51)', () => {
  it('moves one calendar day at a time, across months and years', () => {
    expect(shiftDay('2026-12-14', -1)).toBe('2026-12-13');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('never goes past today', () => {
    expect(clampDay('2026-12-15', '2026-12-14')).toBe('2026-12-14');
    expect(clampDay('2026-12-01', '2026-12-14')).toBe('2026-12-01');
  });

  it('keeps "Not a deposit" and messages without an amount out', () => {
    expect(isDeposit({ result: 'unparsed', amount: null })).toBe(false);
    expect(isDeposit({ result: 'unparsed', amount: 5000 })).toBe(false);
    expect(isDeposit({ result: 'disabled', amount: null })).toBe(false);
    expect(isDeposit({ result: 'disabled', amount: 5000 })).toBe(true);
    expect(isDeposit({ result: 'unmatched', amount: 5700 })).toBe(true);
  });

  it('names each status the way Recent messages does', () => {
    expect(depositStatus({ result: 'approved' })).toEqual({ label: 'Matched', tone: 'ok' });
    expect(depositStatus({ result: 'unmatched' })).toEqual({
      label: 'No matching transfer',
      tone: 'bad',
    });
    expect(depositStatus({ result: 'ambiguous' }).label).toBe('Needs a person');
    expect(depositStatus({ result: 'disabled' }).label).toBe('Auto-confirm was off');
  });
});
