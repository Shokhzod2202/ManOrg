import { useCallback, useState } from 'react';
import { post } from './api';

/** The answer of POST /client/here. */
export interface HereResult {
  store: { id: string; name: string; address: string | null } | null;
  usesHayPay?: boolean;
  newlyJoined?: boolean;
  scanAnywhere?: boolean;
}

export type HereState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'found'; result: HereResult }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/** The phone's location, once. Null when it is refused, missing or slow. */
function position(): Promise<GeolocationPosition | 'denied' | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(p),
      (e) => resolve(e.code === e.PERMISSION_DENIED ? 'denied' : null),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  });
}

/**
 * Decided 2026-12-16 (owner): when the client opens Scan (since 2026-12-21 also the Map tab), HayPay
 * reads the phone's location once (never in the background) and asks the server which store they
 * are in (within the store's own radius, 40 m unless the store changed it). In a store
 * that uses HayPay they are connected by themselves; the store's own switch says whether they may
 * scan from outside it.
 */
export function useHere() {
  const [state, setState] = useState<HereState>({ kind: 'idle' });
  const check = useCallback(async (): Promise<HereResult | null> => {
    setState({ kind: 'checking' });
    const p = await position();
    if (p === 'denied') {
      setState({ kind: 'denied' });
      return null;
    }
    if (!p) {
      setState({ kind: 'unavailable' });
      return null;
    }
    try {
      const result = await post<HereResult>('/client/here', {
        latitude: p.coords.latitude,
        longitude: p.coords.longitude,
      });
      setState({ kind: 'found', result });
      return result;
    } catch {
      setState({ kind: 'unavailable' });
      return null;
    }
  }, []);
  return { state, check };
}
