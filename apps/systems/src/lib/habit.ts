import { useCallback, useEffect, useRef, useState } from 'react';
import { api, useLoad } from '@manorg/app-native';
import { useSession } from './session';

/**
 * A choice that opens on what this person usually picks, learned per organization from an allowed
 * list only, the same record the website uses. It shows on screen, changes with one tap, and
 * Settings → Smart defaults on the website lists it, turns it off and clears it.
 */
export function useHabit<T extends string>(
  key: 'stock.cover' | 'shifts.span' | 'pick.copy',
  fallback: T,
  allowed: readonly T[],
): [value: T, pick: (v: T) => void, learned: boolean] {
  const { me } = useSession();
  const on = me?.preferences?.smartDefaults !== false;
  const saved = useLoad<{ items: { key: string; value: string | null }[] }>(
    on ? '/me/habits' : null,
  );
  const [value, setValue] = useState<T>(fallback);
  const touched = useRef(false);
  const learned = saved.data?.items.find((h) => h.key === key)?.value;
  useEffect(() => {
    if (!touched.current && learned && (allowed as readonly string[]).includes(learned))
      setValue(learned as T);
    // `allowed` is a constant at each call.
  }, [learned]);
  const pick = useCallback(
    (v: T) => {
      touched.current = true;
      setValue(v);
      if (on) void api.post('/me/habits', { key, value: v }).catch(() => undefined);
    },
    [on, key],
  );
  return [value, pick, !touched.current && learned === value];
}
