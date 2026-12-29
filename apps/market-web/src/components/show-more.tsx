'use client';
import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-29 (issue 165): a supplier's list can hold hundreds of items, and drawing them
 * all at once froze the page on a phone (Order took up to a minute, or never opened). A long list
 * draws a part, and the next part as the person nears its end. `resetOn` is what the list shows
 * (the search): when it changes, the list starts from its first part again.
 */
export function useParts(total: number, size: number, resetOn = '') {
  const [state, setState] = useState({ on: resetOn, n: size });
  const n = state.on === resetOn ? state.n : size;
  return {
    /** How many to draw now. */
    n: Math.min(n, total),
    more: total > n ? () => setState({ on: resetOn, n: n + size }) : null,
  };
}

/** The part of the page that scrolls. On a phone it is a panel, not the window. */
function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return null;
}

/** The end of a long list: draws the next part when it comes near, or by the button. */
export function ShowMore({
  n,
  total,
  more,
}: {
  n: number;
  total: number;
  more: (() => void) | null;
}) {
  const end = useRef<HTMLDivElement>(null);
  const next = useRef(more);
  next.current = more;
  useEffect(() => {
    const el = end.current;
    if (!el) return;
    const near = new IntersectionObserver(
      (e) => {
        if (e[0]?.isIntersecting) next.current?.();
      },
      // Early enough that the next part is there before the end is seen.
      { root: scroller(el), rootMargin: '600px' },
    );
    near.observe(el);
    return () => near.disconnect();
    // Looked at again after each part, in case the end is still near.
  }, [n, total]);
  if (!more) return null;
  return (
    <div ref={end} className="stack" style={{ alignItems: 'center' }} data-testid="show-more">
      <span className="muted small">{t('Showing {n} of {total}', { n, total })}</span>
      <button type="button" className="ghost" onClick={more}>
        {t('Show more')}
      </button>
    </div>
  );
}
