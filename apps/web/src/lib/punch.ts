'use client';

import { ApiError, post, type Schemas } from './api';
import { t } from './i18n';
import { currentPosition, PositionError } from './position';

export type PunchAction = 'start' | 'pause' | 'resume' | 'end';
export type PunchResult = Schemas['PunchCard'] & {
  endRefused?: { reason: 'OUTPUT_NEEDED'; shiftDate: string } | null;
};

/**
 * Decided 2026-11-29: one punch, sending where the phone is when the organization asks for it.
 * Only Start shift needs the position to go ahead; pause, resume and end without it are recorded
 * as outside the bakery.
 */
export async function sendPunch(
  action: PunchAction,
  needsLocation: boolean,
  onLocating?: (on: boolean) => void,
): Promise<PunchResult> {
  let location: { latitude: number; longitude: number; accuracy?: number } | undefined;
  if (needsLocation) {
    onLocating?.(true);
    try {
      // Only Start shift needs the position; the others go ahead after a short wait without it
      // (and are marked as outside the bakery), so nobody is ever stuck.
      location = await currentPosition(action === 'start' ? 20_000 : 8_000);
    } catch (e) {
      if (action === 'start')
        throw new ApiError(
          0,
          'LOCATION_NEEDED',
          e instanceof PositionError && e.reason === 'denied'
            ? t('Allow this app to use your location, then try Start shift again.')
            : t(
                'Your location could not be found. Go outside or turn on location, then try again.',
              ),
        );
    } finally {
      onLocating?.(false);
    }
  }
  return post<PunchResult>(
    '/punch',
    { action, ...(location ? { location } : {}) },
    // The punch card shows its own translated message (distance, location).
    { idempotencyKey: crypto.randomUUID(), quiet: true },
  );
}

/** A punch error in the person's language, with the distance when it applies. */
export function punchError(err: ApiError, radiusM?: number): ApiError {
  if (err.code === 'TOO_FAR_FROM_BAKERY')
    return new ApiError(
      err.status,
      err.code,
      t('You are not at the bakery: about {d} away. Start your shift within {m} m of it.', {
        d: distanceText(Number(err.fields?.distanceM?.[0])),
        m: err.fields?.radiusM?.[0] ?? radiusM ?? 100,
      }),
    );
  if (err.code === 'LOCATION_NEEDED' && err.status !== 0)
    return new ApiError(
      err.status,
      err.code,
      t('Allow this app to use your location, then try Start shift again.'),
    );
  return err;
}

/** 85 → "85 m", 1112 → "1.1 km". */
export function distanceText(m: number): string {
  if (!Number.isFinite(m)) return '?';
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}
