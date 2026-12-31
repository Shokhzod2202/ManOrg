'use client';
import { useEffect } from 'react';
import { dayMonth, won } from '../lib/format';
import { intl, mark, t } from '../lib/i18n';

/** Decided 2026-12-09 (docs/client/MANUAL.md section 7): a client's purchase pass starts HP1. */
export const isPass = (code: string) => code.trim().startsWith('HP1.');

export interface PassCheck {
  valid: boolean;
  reason: 'unknown' | 'used' | 'expired' | 'not_paid' | 'refunded' | 'replaced' | null;
  usedAt: string | null;
  /** Decided 2026-12-10: the person checking bought it themselves (a warning; audited). */
  ownPass?: boolean;
  /** Decided 2026-12-16: valid, but the store still checks the bank transfer by hand. */
  waiting?: boolean;
  /** Decided 2026-12-30: valid, and the client pays by this day (Pay later). */
  payBy?: string | null;
  purchase: {
    receiptNo: string;
    itemCount: number;
    total: number;
    client: string | null;
    transferAmount?: number;
    senderName?: string | null;
    /** Decided 2026-12-10: the buyer works at this store. */
    staff?: boolean;
    lines: { name: string; quantity: number; unitPrice: number }[];
  } | null;
}

const REASONS: Record<NonNullable<PassCheck['reason']>, string> = {
  unknown: mark('Not a pass of this store.'),
  used: mark('Already used.'),
  expired: mark('This pass has expired. Ask the client to open it again.'),
  not_paid: mark('Not paid.'),
  refunded: mark('This purchase was refunded.'),
  replaced: mark('An older pass. Ask the client to open the purchase again.'),
};

function beep(ok: boolean) {
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const notes = ok ? [880, 1320] : [220, 220];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      const at = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.2, at);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.14);
      o.start(at);
      o.stop(at + 0.15);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    /* no sound here: the colour still shows */
  }
}

/**
 * PASS-4: the full-screen answer after staff scan a client's pass. Green for a valid pass of this
 * store, red with the reason otherwise. Tap anywhere to scan the next one.
 */
export function PassResult({ result, onClose }: { result: PassCheck; onClose: () => void }) {
  useEffect(() => {
    beep(result.valid);
    navigator.vibrate?.(result.valid ? 120 : [80, 60, 80]);
  }, [result]);
  const p = result.purchase;
  const waiting = result.valid && !!result.waiting;
  const used =
    result.reason === 'used' && result.usedAt
      ? t('Already used at {time}.', {
          time: new Date(result.usedAt).toLocaleTimeString(intl(), {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: 'Asia/Seoul',
          }),
        })
      : null;
  return (
    <button
      type="button"
      className={`pass-result ${waiting ? 'waiting' : result.valid ? 'ok' : 'bad'}`}
      onClick={onClose}
      data-testid="pass-result"
      data-valid={result.valid ? 'yes' : 'no'}
      data-waiting={waiting ? 'yes' : undefined}
    >
      <span className="pass-mark" aria-hidden>
        {waiting ? '🕓' : result.valid ? '✓' : '✕'}
      </span>
      <b className="pass-title">
        {result.valid && result.payBy
          ? t('Pays later')
          : waiting
            ? t('Payment under manual check')
            : result.valid
              ? t('Paid')
              : t('Not valid')}
      </b>
      {waiting && p ? (
        <span className="pass-wait-note" data-testid="pass-waiting">
          {result.payBy
            ? t('They may leave with the items and send {amount} by {day}.', {
                amount: won(p.transferAmount ?? p.total),
                day: dayMonth(result.payBy),
              })
            : t(
                'The bank SMS did not confirm {amount} from {sender}. They may leave; check the transfer later in Handheld checkout.',
                { amount: won(p.transferAmount ?? p.total), sender: p.senderName || '—' },
              )}
        </span>
      ) : null}
      {result.valid && p ? (
        <span className="pass-sub">
          {t('{n} items · {total}', { n: p.itemCount, total: won(p.total) })}
          {p.client ? ` · ${p.client}` : ''}
        </span>
      ) : (
        <span className="pass-sub">{used ?? t(REASONS[result.reason ?? 'unknown'])}</span>
      )}
      {p?.staff ? (
        <span className="pill warn" data-testid="pass-staff">
          {t('Staff of this store')}
        </span>
      ) : null}
      {result.ownPass ? (
        <span className="pass-own" data-testid="pass-own">
          {t('This is your own purchase. Ask a colleague to check it.')}
        </span>
      ) : null}
      {result.valid && p?.lines.length ? (
        <span className="pass-lines">
          {p.lines.map((l, i) => (
            <span key={i}>
              {l.quantity} × {l.name}
            </span>
          ))}
        </span>
      ) : null}
      <span className="pass-hint">{t('Tap to scan the next one')}</span>
    </button>
  );
}
