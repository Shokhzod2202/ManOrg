import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentPosition, PositionError } from './position';

/**
 * Decided 2026-11-30: finding the phone's position never waits forever. Telegram's location
 * service or a location prompt nobody answers may never call back; the punch buttons must not
 * stay stuck on "Checking that you are at the bakery…".
 */
const g = globalThis as unknown as { window?: unknown; navigator?: unknown };

afterEach(() => {
  vi.useRealTimers();
  delete g.window;
});

describe('currentPosition', () => {
  it('gives up after the time allowed when nothing ever answers', async () => {
    vi.useFakeTimers();
    g.window = {
      Telegram: {
        WebApp: {
          LocationManager: {
            isInited: true,
            isLocationAvailable: true,
            getLocation: () => undefined,
          },
        },
      },
    };
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: () => undefined } });
    const p = currentPosition(8000);
    const caught = p.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(8001);
    const err = await caught;
    expect(err).toBeInstanceOf(PositionError);
    expect((err as PositionError).reason).toBe('unavailable');
    vi.unstubAllGlobals();
  });

  it('uses the browser when Telegram has no position', async () => {
    g.window = { Telegram: { WebApp: {} } };
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (ok: (p: unknown) => void) =>
          ok({ coords: { latitude: 37.5, longitude: 127, accuracy: 10 } }),
      },
    });
    await expect(currentPosition(5000)).resolves.toEqual({
      latitude: 37.5,
      longitude: 127,
      accuracy: 10,
    });
    vi.unstubAllGlobals();
  });
});
