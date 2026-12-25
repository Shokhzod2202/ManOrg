'use client';

import { useEffect } from 'react';
import { t } from '../lib/i18n';
import { OnBody } from './on-body';

/**
 * Plain words for a stock action, the same shape on every confirm:
 * "Write off: removes 3 → 27". `left` is what remains after the removal.
 */
export function removalLine(action: string, removes: number, left: number): string {
  return t('{action}: removes {removes} → {left}', { action, removes, left });
}

/**
 * A short confirm before a stock change. The line is the whole decision, in plain words,
 * and it does not save until the person confirms.
 */
export function ConfirmDialog({
  title,
  line,
  detail,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  line: string;
  detail?: string;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <OnBody>
      <div className="sheet-wrap confirm-wrap" onClick={onCancel} data-testid="confirm-dialog">
        <div
          className="sheet stack confirm-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="grab" aria-hidden />
          <h2 id="confirm-title" style={{ margin: 0 }}>
            {title}
          </h2>
          <p data-testid="confirm-line" style={{ margin: 0 }}>
            {line}
          </p>
          {detail ? <p className="muted small">{detail}</p> : null}
          <div className="row">
            <button type="button" onClick={onConfirm} disabled={busy} data-testid="confirm-yes">
              {confirmLabel}
            </button>
            <button type="button" className="ghost" onClick={onCancel} disabled={busy}>
              {t('Cancel')}
            </button>
          </div>
        </div>
      </div>
    </OnBody>
  );
}
