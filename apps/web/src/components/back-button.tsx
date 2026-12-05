'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-03: a small back arrow at the top left of every page, to undo an accidental
 * tap. It goes to the page before, inside the app; with no page before (a link from Telegram, a
 * reload) it goes one level up: New order → Orders → Today. Hidden on the home page when there is
 * nowhere to go back to.
 */

const KEY = 'manorg.backDepth';
let lastPath: string | null = null;
let poppedBack = false;

function readDepth(): number {
  try {
    return Number(window.sessionStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}
function writeDepth(n: number) {
  try {
    window.sessionStorage.setItem(KEY, String(Math.max(0, n)));
  } catch {
    // Storage blocked: the arrow then goes one level up.
  }
  window.dispatchEvent(new Event('manorg:back-depth'));
}

/** Counts the pages visited in this tab; mounted once, in the app shell. */
export function useBackTracker() {
  const path = usePathname();
  useEffect(() => {
    const onPop = () => {
      poppedBack = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (lastPath === null) {
      lastPath = path;
      return;
    }
    if (path === lastPath) return;
    lastPath = path;
    writeDepth(readDepth() + (poppedBack ? -1 : 1));
    poppedBack = false;
  }, [path]);
  // Signed out: the next sign-in starts afresh.
  useEffect(
    () => () => {
      lastPath = null;
      writeDepth(0);
    },
    [],
  );
}

/** One level up: /app/orders/new → /app/orders → /app. */
const parentOf = (path: string) =>
  path.split('/').length > 3 ? path.slice(0, path.lastIndexOf('/')) : '/app';

/**
 * Back to the page before inside the app, else one level up (the back arrow and, decided
 * 2026-12-04, the bell tapped again on Notifications).
 */
export function useGoBack() {
  const router = useRouter();
  const path = usePathname();
  return () => {
    if (readDepth() > 0) router.back();
    else router.push(parentOf(path));
  };
}

export function BackButton({ className = '' }: { className?: string }) {
  const router = useRouter();
  const path = usePathname();
  const [depth, setDepth] = useState(0);
  useEffect(() => {
    const sync = () => setDepth(readDepth());
    sync();
    window.addEventListener('manorg:back-depth', sync);
    return () => window.removeEventListener('manorg:back-depth', sync);
  }, []);
  if (!path.startsWith('/app')) return null;
  if (path === '/app' && depth === 0) return null;
  return (
    <button
      type="button"
      className={`back-btn ${className}`}
      aria-label={t('Back')}
      title={t('Back')}
      data-testid="back"
      onClick={() => {
        if (depth > 0) router.back();
        else router.push(parentOf(path));
      }}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden data-fixed>
        <path
          d="M15 5l-7 7 7 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
