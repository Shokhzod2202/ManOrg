'use client';
import { useEffect, useState } from 'react';
import { dayMonth, won } from '../lib/format';
import { intl, t } from '../lib/i18n';
import type { Purchase } from '../lib/types';
import { Qr } from './qr';

/**
 * MANUAL C5 (PASS-1 to PASS-4): the pass, full screen. A large QR code, a green "Paid", the store
 * and the total, and a running clock, so a screenshot is easy to tell from the live screen. The
 * screen is kept awake while it shows.
 */
export function PassScreen({
  code,
  expiresAt,
  purchase,
  onClose,
  waiting = false,
  payBy = null,
}: {
  code: string;
  expiresAt: string;
  purchase: Purchase;
  onClose: () => void;
  /** Decided 2026-12-16 (owner): the store checks the transfer by hand; the client may leave. */
  waiting?: boolean;
  /** Decided 2026-12-30: taken to pay later, by this day. */
  payBy?: string | null;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  // Keep the screen on (where the browser allows it); taken again when the page comes back.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const take = async () => {
      try {
        lock = (await navigator.wakeLock?.request('screen')) ?? null;
      } catch {
        lock = null;
      }
    };
    const back = () => {
      if (document.visibilityState === 'visible') void take();
    };
    void take();
    document.addEventListener('visibilitychange', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  const left = Math.max(0, Math.round((Date.parse(expiresAt) - now.getTime()) / 1000));
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  const clock = now.toLocaleTimeString(intl(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Seoul',
  });
  return (
    <div className="pass-screen" role="dialog" aria-modal="true" aria-label={t('Your pass')}>
      {waiting ? (
        <span className="paid waiting" data-testid="pass-waiting">
          🕓 {payBy ? t('Pays by {day}', { day: dayMonth(payBy) }) : t('Payment being checked')}
        </span>
      ) : (
        <span className="paid" data-testid="pass-paid">
          ✓ {t('Paid')}
        </span>
      )}
      <strong>{purchase.store.name}</strong>
      <span>
        {won(purchase.total)} · {t('Receipt {no}', { no: purchase.receiptNo })}
      </span>
      {left > 0 ? (
        <div data-testid="pass-qr" data-code={code}>
          <Qr text={code} size={300} label={t('Your pass')} />
        </div>
      ) : (
        <div className="notice error">{t('This pass ran out. Close it and show a new one.')}</div>
      )}
      <div className="clock" aria-live="off">
        {clock}
      </div>
      <span className="muted small">
        {left > 0
          ? t('Show this to the store at the door. Works once, for {m}:{s} more.', { m: mm, s: ss })
          : null}
      </span>
      <button type="button" className="ghost" onClick={onClose} data-testid="pass-close">
        {t('Close')}
      </button>
    </div>
  );
}
