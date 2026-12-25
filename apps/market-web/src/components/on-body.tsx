'use client';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Decided 2026-12-26 (owner): every pop-up is drawn on the page body. On an iPhone the phone
 * shell's scroller is a layer of its own, so a pop-up left inside it goes under the tab bar and
 * its buttons cannot be seen or tapped, whatever its z-index.
 */
export function OnBody({ children }: { children: ReactNode }) {
  return typeof document === 'undefined' ? children : createPortal(children, document.body);
}
