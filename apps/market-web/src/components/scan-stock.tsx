'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { ErrorNote } from './ui';
import { shortDate } from '../lib/format';
import { mark, t } from '../lib/i18n';

/**
 * The Scan card's stock actions, in reading order for a 2 by 2 grid:
 * Stock in, Log Count, then Write off, Sold.
 * Log Count sets the absolute amount; Stock in still adds.
 */
export const SCAN_MOVES = [
  ['receive', mark('Stock in')],
  ['count', mark('Log Count')],
  ['waste', mark('Write off')],
  ['sale', mark('Sold')],
] as const;

export type ScanMove = (typeof SCAN_MOVES)[number][0];

export function ScanMoves({
  mode,
  onMode,
}: {
  mode: ScanMove | null;
  onMode: (mode: ScanMove) => void;
}) {
  return (
    <div className="scan-moves" data-testid="scan-moves">
      {SCAN_MOVES.map(([m, label]) => (
        <button
          key={m}
          type="button"
          className={mode === m ? '' : 'ghost'}
          aria-pressed={mode === m}
          data-testid={`scan-move-${m}`}
          onClick={() => onMode(m)}
        >
          {t(label)}
        </button>
      ))}
    </div>
  );
}

export interface ScanLot {
  id: string;
  quantity: number;
  expiresOn: string | null;
  lotCode?: string | null;
  location: { name: string };
}

/**
 * The batch list on the Scan card. Collapsed until opened, with the row count in the header,
 * so the actions stay above a long list.
 */
export function ScanHistory({ lots }: { lots: ScanLot[] }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) panel.current?.scrollIntoView({ block: 'end' });
  }, [open]);
  return (
    <div className="scan-history" ref={panel}>
      <button
        type="button"
        className="scan-history-toggle"
        aria-expanded={open}
        aria-controls="scan-history-list"
        data-testid="scan-history"
        onClick={() => setOpen((v) => !v)}
      >
        <span>{t('History ({n})', { n: lots.length })}</span>
        <Icon name={open ? 'down' : 'right'} size={18} />
      </button>
      {open ? (
        <div className="list" id="scan-history-list" data-testid="scan-history-list">
          {lots.map((l) => (
            <div key={l.id} className="list-row">
              <span className="grow">
                <b>{l.location.name}</b>
                <span className="muted small">
                  {l.expiresOn
                    ? t('Expires {expiresOn}', { expiresOn: shortDate(l.expiresOn) })
                    : t('No expiry date')}
                </span>
              </span>
              <b>{l.quantity}</b>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Asks before a Scan card save. Confirm is the primary button; Cancel and Escape return to the
 * form. Focus stays inside the dialog. The card is padded above the floating tab bar.
 */
export function ScanConfirm({
  title,
  message,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = panel.current;
    if (!root) return;
    const previously =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = [...root.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !root.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previously?.focus();
    };
  }, [onCancel]);
  return (
    <div
      className="sheet-wrap scan-confirm-wrap"
      data-testid="scan-confirm-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="sheet scan-confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-confirm-title"
        aria-describedby="scan-confirm-text"
        tabIndex={-1}
        ref={panel}
        data-testid="scan-confirm"
      >
        <h2 id="scan-confirm-title">{title}</h2>
        <p id="scan-confirm-text" data-testid="scan-confirm-text">
          {message}
        </p>
        <ErrorNote error={error} />
        <button type="button" onClick={onConfirm} disabled={busy} data-testid="scan-confirm-ok">
          {t('Confirm')}
        </button>
        <button
          type="button"
          className="ghost"
          onClick={onCancel}
          disabled={busy}
          data-testid="scan-confirm-cancel"
        >
          {t('Cancel')}
        </button>
      </div>
    </div>
  );
}

/** Shown when a sale (or other take) asked for more than was on the shelf, until a count is logged. */
export function NeedsCountBadge() {
  return (
    <span className="pill warn" data-testid="needs-count">
      {t('Needs count')}
    </span>
  );
}
