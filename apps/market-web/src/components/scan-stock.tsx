'use client';
import { mark, t } from '../lib/i18n';

/** The Scan card's stock actions. Log Count sets the absolute amount; Stock in still adds. */
export const SCAN_MOVES = [
  ['receive', mark('Stock in')],
  ['sale', mark('Sold')],
  ['waste', mark('Write off')],
  ['count', mark('Log Count')],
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

/** Shown when a sale (or other take) asked for more than was on the shelf, until a count is logged. */
export function NeedsCountBadge() {
  return (
    <span className="pill warn" data-testid="needs-count">
      {t('Needs count')}
    </span>
  );
}
