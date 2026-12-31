import { describe, expect, it } from 'vitest';
import { regionOf } from './arrival-region';

const place = { enabled: true, latitude: 37.5, longitude: 127, radiusM: 60 };
describe('what the phone watches for', () => {
  it('only a workplace that has a place and the reminder on', () => {
    expect(regionOf({ ...place, enabled: false }, 'o')).toBeNull();
    expect(regionOf({ ...place, latitude: null }, 'o')).toBeNull();
    expect(regionOf(null, 'o')).toBeNull();
  });
  it('only arriving, never leaving, and a circle phones can notice', () => {
    expect(regionOf(place, 'o')).toMatchObject({
      identifier: 'o',
      radius: 100,
      notifyOnEnter: true,
      notifyOnExit: false,
    });
    expect(regionOf({ ...place, radiusM: 250 }, 'o')?.radius).toBe(250);
  });
});
