'use client';

/** Decided 2026-11-29: where the device is, once, for Start shift at the bakery. */
export interface Position {
  latitude: number;
  longitude: number;
  /** Metres. */
  accuracy?: number;
}

type TelegramLocation = {
  isInited?: boolean;
  isLocationAvailable?: boolean;
  init?: (cb?: () => void) => void;
  getLocation?: (
    cb: (
      data: { latitude: number; longitude: number; horizontal_accuracy?: number } | null,
    ) => void,
  ) => void;
};

/** Why the position could not be had: the person said no, or the device cannot tell. */
export class PositionError extends Error {
  constructor(readonly reason: 'denied' | 'unavailable') {
    super(reason);
  }
}

function fromTelegram(lm: TelegramLocation): Promise<Position | null> {
  return new Promise((resolve) => {
    const ask = () => {
      if (!lm.isLocationAvailable || !lm.getLocation) return resolve(null);
      lm.getLocation((d) =>
        resolve(
          d
            ? { latitude: d.latitude, longitude: d.longitude, accuracy: d.horizontal_accuracy }
            : null,
        ),
      );
    };
    if (lm.isInited) ask();
    else if (lm.init) lm.init(ask);
    else resolve(null);
  });
}

function fromBrowser(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new PositionError('unavailable'));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          latitude: p.coords.latitude,
          longitude: p.coords.longitude,
          accuracy: p.coords.accuracy,
        }),
      (e) => reject(new PositionError(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable')),
      // Always a fresh position: someone who just walked in must not get the old one.
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

/**
 * Inside the Telegram mini app its own location service is used when there is one (Telegram may
 * block the browser's); otherwise the browser's. Nothing is stored on the device.
 */
export async function currentPosition(maxMs = 20_000): Promise<Position> {
  // Decided 2026-11-30: never wait forever. Telegram's location service, or a location prompt
  // nobody answers, may never call back; after maxMs the position counts as unavailable.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PositionError('unavailable')), maxMs);
  });
  const find = async () => {
    const lm = (window.Telegram?.WebApp as { LocationManager?: TelegramLocation } | undefined)
      ?.LocationManager;
    if (lm) {
      // Telegram gets part of the time; the browser's location gets the rest.
      const p = await Promise.race([
        fromTelegram(lm).catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), Math.min(8_000, maxMs / 2))),
      ]);
      if (p) return p;
    }
    return fromBrowser();
  };
  try {
    return await Promise.race([find(), late]);
  } finally {
    clearTimeout(timer);
  }
}
