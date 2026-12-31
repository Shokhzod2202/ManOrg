import { describe, expect, it } from 'vitest';
import { nightShiftDay, teamCooking } from './output-days';

describe('the output pages of an admin', () => {
  const day = (date: string, minutes: number, n = 0) => ({
    date,
    minutes,
    products: Array.from({ length: n }),
  });

  it('finds the shift that a morning-after log belongs to', () => {
    const late = day('2026-12-01', 0, 2);
    expect(nightShiftDay(late, [day('2026-11-30', 480), late])).toBe('2026-11-30');
    // That day has its own output, or no shift, or this one has a shift.
    expect(nightShiftDay(late, [day('2026-11-30', 480, 1), late])).toBeNull();
    expect(nightShiftDay(late, [day('2026-11-30', 0), late])).toBeNull();
    expect(nightShiftDay(day('2026-12-01', 60, 2), [day('2026-11-30', 480)])).toBeNull();
  });

  it('shows what a team cooked once, with everyone in it', () => {
    const l = {
      team: { id: 't', name: 'Morning' },
      productId: 'p',
      name: 'Pilaf',
      quantity: 20,
      members: [
        { id: 'a', name: 'Aziz' },
        { id: 'b', name: 'Bek' },
      ],
    };
    const person = { output: { team: [l] } } as never;
    expect(teamCooking([person, person, { output: null }])).toEqual([
      { key: 't:p', team: 'Morning', product: 'Pilaf', quantity: 20, members: ['Aziz', 'Bek'] },
    ]);
  });
});
