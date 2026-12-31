import { type ComponentRef, useRef } from 'react';
import type { ScrollViewInstance, View } from 'react-native';

/** A message or a link opens a list at one of its rows ("#task-…"): that row is lit and in view. */
export function useLit(path: string, prefix: string) {
  const lit = new RegExp(`#${prefix}-([\\w-]+)$`).exec(path)?.[1];
  const scroll = useRef<ScrollViewInstance>(null);
  const shown = useRef(false);
  const toLit = (el: ComponentRef<typeof View> | null) => {
    if (!el || shown.current) return;
    shown.current = true;
    setTimeout(
      () => el.measureInWindow((_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 220) })),
      250,
    );
  };
  return { lit, scroll, toLit };
}
