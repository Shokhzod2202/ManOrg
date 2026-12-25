import { describe, expect, it } from 'vitest';
import { ApiError } from '../lib/api';
import { setLocale } from '../lib/i18n';
import { PositionError } from '../lib/position';
import { distanceText, punchMessage } from './punch-card';

describe('punch card messages (decided 2026-12-26)', () => {
  it('says how far away the person is, and never "bakery" in a store', () => {
    setLocale('en');
    const far = new ApiError(422, 'TOO_FAR_FROM_BAKERY', 'You are about 1112 m from the bakery.', {
      distanceM: ['1112'],
      radiusM: ['100'],
    });
    expect(punchMessage(far)).toBe(
      'You are not at your workplace: about 1.1 km away. Start your shift within 100 m of it.',
    );
    expect(distanceText(85)).toBe('85 m');
    expect(distanceText(Number.NaN)).toBe('?');
  });

  it('tells a refused location apart from one that cannot be found', () => {
    setLocale('en');
    expect(punchMessage(new PositionError('denied'))).toContain('Allow this app');
    expect(punchMessage(new PositionError('unavailable'))).toContain('could not be found');
    expect(punchMessage(new ApiError(422, 'LOCATION_NEEDED', 'x'))).toContain('Allow this app');
    expect(punchMessage(new ApiError(409, 'PUNCH_NOT_ALLOWED', 'Already started.'))).toBe(
      'Already started.',
    );
  });
});
