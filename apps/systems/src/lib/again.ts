import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';

/** Reads again when the person comes back to this screen from one opened on top of it. */
export function useAgain(reload: () => Promise<void>) {
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) first.current = false;
      else void reload();
    }, [reload]),
  );
}
