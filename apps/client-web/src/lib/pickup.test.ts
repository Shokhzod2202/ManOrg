import { describe, expect, it } from 'vitest';
import { firstPickup, pickupDays, pickupIso, seoulParts } from './pickup';

const at = (s: string) => Date.parse(`${s}+09:00`);

describe('pickup times (Seoul)', () => {
  it('offers an hour from now, on the half hour', () => {
    expect(firstPickup(at('2026-12-30T12:10:00'))).toEqual({ day: '2026-12-30', time: '13:30' });
    expect(firstPickup(at('2026-12-30T12:00:00'))).toEqual({ day: '2026-12-30', time: '13:00' });
  });
  it('offers 10:00 at night and early in the morning', () => {
    expect(firstPickup(at('2026-12-30T20:40:00'))).toEqual({ day: '2026-12-31', time: '10:00' });
    expect(firstPickup(at('2026-12-31T23:40:00'))).toEqual({ day: '2027-01-01', time: '10:00' });
    expect(firstPickup(at('2026-12-30T02:00:00'))).toEqual({ day: '2026-12-30', time: '10:00' });
  });
  it('lists seven days from today and sends Seoul time', () => {
    const days = pickupDays(at('2026-12-30T00:30:00'));
    expect([days[0], days.at(-1), days.length]).toEqual(['2026-12-30', '2027-01-05', 7]);
    expect(pickupIso('2026-12-30', '13:30')).toBe('2026-12-30T04:30:00.000Z');
    expect(seoulParts(Date.parse('2026-12-30T04:30:00Z')).time).toBe('13:30');
  });
});
