'use client';
import { type ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const SCROLLER = '[data-testid=shell-scroller]';

/**
 * The catalog sits in the phone shell's scroller, not the window. A review sheet
 * left inside that scroller lets a swipe move the products behind it. Lock both,
 * and pin the body the way iOS needs (position fixed at the current scroll) so
 * the gesture cannot chain. Closing puts the catalog back where it was.
 */
function useLockBackgroundScroll(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const scroller = document.querySelector(SCROLLER);
    const body = document.body;
    const html = document.documentElement;
    const scrollY = window.scrollY;
    const scrollerTop = scroller instanceof HTMLElement ? scroller.scrollTop : 0;
    const prev = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      scrollerOverflow: scroller instanceof HTMLElement ? scroller.style.overflow : '',
    };
    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    if (scroller instanceof HTMLElement) {
      scroller.style.overflow = 'hidden';
      scroller.scrollTop = scrollerTop;
    }
    return () => {
      html.style.overflow = prev.htmlOverflow;
      body.style.overflow = prev.bodyOverflow;
      body.style.position = prev.bodyPosition;
      body.style.top = prev.bodyTop;
      body.style.left = prev.bodyLeft;
      body.style.right = prev.bodyRight;
      body.style.width = prev.bodyWidth;
      if (scroller instanceof HTMLElement) {
        scroller.style.overflow = prev.scrollerOverflow;
        scroller.scrollTop = scrollerTop;
      }
      window.scrollTo(0, scrollY);
    };
  }, [active]);
}

/**
 * Review order, drawn on the body so the tab bar cannot cover it and the catalog
 * scroller cannot take the swipe. The lines scroll; the total and the action stay
 * in view, just above the tab bar (see .order-review in globals.css).
 */
export function OrderReviewSheet({
  label,
  onClose,
  head,
  children,
  foot,
}: {
  label: string;
  onClose: () => void;
  /** Title, close, and the day. Stays put while the lines scroll. */
  head: ReactNode;
  children: ReactNode;
  /** Total and the action. Stays put, above the tab bar. */
  foot: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useLockBackgroundScroll(mounted);
  if (!mounted || typeof document === 'undefined') return null;
  return createPortal(
    <div className="order-review-wrap" onClick={onClose}>
      <div
        className="order-review"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid="review"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="order-review-head">
          <span className="grab" aria-hidden />
          {head}
        </div>
        <div className="order-review-scroll" data-testid="review-scroll">
          {children}
        </div>
        <div className="order-review-foot" data-testid="review-foot">
          {foot}
        </div>
      </div>
    </div>,
    document.body,
  );
}
