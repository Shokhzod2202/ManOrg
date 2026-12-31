import { useEffect, useState } from 'react';
import { cubicBezier, useReducedMotion } from 'react-native-reanimated';

const EASE = cubicBezier(0.2, 0.8, 0.2, 1);

/** A number that counts up to its value, at once when the phone asks for less motion. */
export function useCountUp(value: number, ms = 1100): number {
  const still = useReducedMotion();
  const [shown, setShown] = useState(still ? value : 0);
  useEffect(() => {
    if (still) {
      setShown(value);
      return;
    }
    let frame = 0;
    const start = Date.now();
    const step = () => {
      const p = Math.min(1, (Date.now() - start) / ms);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, ms, still]);
  return shown;
}

/** The entrance movements of Today, as on the website; nothing moves when less motion is asked. */
export function useMoves() {
  const still = useReducedMotion();
  const make = (from: object, to: object, ms: number, delay: number) =>
    still
      ? null
      : {
          animationName: { from, to },
          animationDuration: ms,
          animationDelay: delay,
          animationTimingFunction: EASE,
          animationFillMode: 'both' as const,
        };
  return {
    /** Rises from the floor. */
    rise: (delay: number) =>
      make({ transform: [{ scaleY: 0 }] }, { transform: [{ scaleY: 1 }] }, 900, delay),
    /** Fills from the left. */
    fill: (delay: number) =>
      make({ transform: [{ scaleX: 0 }] }, { transform: [{ scaleX: 1 }] }, 1100, delay),
    /** Appears a little lower, then settles. */
    settle: (delay: number, ms = 450) =>
      make(
        { opacity: 0, transform: [{ translateY: 8 }] },
        { opacity: 1, transform: [{ translateY: 0 }] },
        ms,
        delay,
      ),
  };
}
