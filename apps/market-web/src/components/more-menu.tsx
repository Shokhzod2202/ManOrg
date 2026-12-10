'use client';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';

export interface MoreItem {
  label: string;
  onSelect: () => void;
  /** Shown apart and in red: for steps that are hard to undo. */
  danger?: boolean;
  disabled?: boolean;
  testId?: string;
}

/**
 * Decided 2026-12-10 (owner): actions that should not be pressed by accident (making someone an
 * owner, handing over ownership) sit behind a ⋯ button instead of on the row. Closes on a choice,
 * a tap outside or Escape.
 */
export function MoreMenu({
  items,
  label,
  testId,
  children,
}: {
  items: MoreItem[];
  label?: string;
  testId?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const plain = items.filter((i) => !i.danger);
  const danger = items.filter((i) => i.danger);
  const item = (i: MoreItem) => (
    <button
      key={i.label}
      type="button"
      role="menuitem"
      className={i.danger ? 'danger' : ''}
      disabled={i.disabled}
      data-testid={i.testId}
      onClick={() => {
        setOpen(false);
        i.onSelect();
      }}
    >
      {i.label}
    </button>
  );
  return (
    <span className="more-menu" ref={box}>
      <button
        type="button"
        className="more-btn"
        aria-label={label ?? t('More actions')}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => setOpen(!open)}
      >
        ⋯
      </button>
      {open ? (
        <span className="more-list" role="menu">
          {children}
          {plain.map(item)}
          {plain.length && danger.length ? <hr /> : null}
          {danger.map(item)}
        </span>
      ) : null}
    </span>
  );
}
