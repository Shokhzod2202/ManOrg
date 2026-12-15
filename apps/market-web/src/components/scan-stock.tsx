'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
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

/** Shown when a sale (or other take) asked for more than was on the shelf, until a count is logged. */
export function NeedsCountBadge() {
  return (
    <span className="pill warn" data-testid="needs-count">
      {t('Needs count')}
    </span>
  );
}
