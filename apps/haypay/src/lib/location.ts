import { useCallback, useEffect, useState } from 'react';
import { api, whereAmI } from '@manorg/app-native';

export interface HereResult {
  store: { id: string; name: string; address: string | null } | null;
  usesHayPay?: boolean;
  newlyJoined?: boolean;
  scanAnywhere?: boolean;
}
export type HereState =
  | { kind: 'idle' }
  | { kind: 'ask' }
  | { kind: 'checking' }
  | { kind: 'found'; result: HereResult }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/** Which store the client is standing in; a HayPay store connects them by itself. */
export function useHere(onFound: (r: HereResult) => void) {
  const [state, setState] = useState<HereState>({ kind: 'idle' });
  const check = useCallback(
    async (mayAsk: boolean) => {
      setState({ kind: 'checking' });
      const p = await whereAmI(mayAsk);
      if (p === 'ask' || p === 'denied') return setState({ kind: p });
      if (!p) return setState({ kind: 'unavailable' });
      try {
        const result = await api.post<HereResult>('/client/here', {
          latitude: p.lat,
          longitude: p.lng,
        });
        setState({ kind: 'found', result });
        onFound(result);
      } catch {
        setState({ kind: 'unavailable' });
      }
    },
    [onFound],
  );
  return { state, check };
}

/** Runs a check once, when the screen opens. */
export function useOnce(f: () => void) {
  useEffect(() => {
    f();
    // Once, on purpose: the check is asked for again only by the person.
  }, []);
}
