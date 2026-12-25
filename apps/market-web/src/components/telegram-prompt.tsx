'use client';
import { useEffect, useState } from 'react';
import { Qr } from './qr';
import { telegramStatus, useTelegramConnect } from './telegram-connect';
import { ErrorNote } from './ui';
import { useSession } from '../lib/session';
import { t } from '../lib/i18n';
import { OnBody } from './on-body';

/** "Not now" hides the pop-up on this device for three days. */
const SNOOZE_MS = 3 * 86_400_000;
const keyOf = (userId: string) => `haydar-store:tg-prompt:${userId}`;

function snoozed(userId: string): boolean {
  try {
    const at = Number(localStorage.getItem(keyOf(userId)) ?? 0);
    return Date.now() - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

function snooze(userId: string): void {
  try {
    localStorage.setItem(keyOf(userId), String(Date.now()));
  } catch {
    // Storage blocked: it simply shows again next time.
  }
}

/**
 * Decided 2026-12-11 (owner): a person whose Telegram is not connected gets a pop-up on Today
 * offering to connect it, so orders, deliveries and payments reach them with the app closed. It
 * shows only when the server has the store bot, closes with one tap ("Not now", the backdrop or
 * Escape) and then stays away on this device for three days. Settings → Telegram does the same.
 */
export function TelegramPrompt() {
  const { me } = useSession();
  const userId = me?.id ?? null;
  const [open, setOpen] = useState(false);
  const [bot, setBot] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const tg = useTelegramConnect(() => {
    void telegramStatus()
      .then((s) => setDone(s.connected))
      .catch(() => undefined);
  });

  useEffect(() => {
    if (!userId || snoozed(userId)) return;
    let live = true;
    telegramStatus()
      .then((s) => {
        if (!live || !s.available || s.connected) return;
        setBot(s.botUsername ?? null);
        setOpen(true);
      })
      .catch(() => undefined); // never in the way: no pop-up when the status cannot be read
    return () => {
      live = false;
    };
  }, [userId]);

  const close = () => {
    if (userId && !done) snooze(userId);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  });

  if (!open) return null;
  return (
    <OnBody>
      <div
        className="sheet-wrap tg-prompt-wrap"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <div
          className="sheet tg-prompt"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tg-prompt-title"
          data-testid="telegram-prompt"
        >
          <div className="grab" aria-hidden />
          <div className="tg-prompt-icon" aria-hidden>
            ✈️
          </div>
          {done ? (
            <>
              <strong id="tg-prompt-title" className="tg-prompt-title">
                {t('Telegram is connected')}
              </strong>
              <p className="muted" style={{ margin: 0 }}>
                {t('Your notices now also come to Telegram. Choose which in Settings.')}
              </p>
              <button type="button" onClick={() => setOpen(false)}>
                {t('Done')}
              </button>
            </>
          ) : (
            <>
              <strong id="tg-prompt-title" className="tg-prompt-title">
                {t('Connect Telegram')}
              </strong>
              <p className="muted" style={{ margin: 0 }}>
                {t(
                  'Get new orders, deliveries and payments in Telegram, even when this app is closed.',
                )}
              </p>
              <ErrorNote error={tg.error} />
              {tg.qr ? (
                <div className="stack tg-qr">
                  <Qr text={tg.qr} size={200} label={t('QR code to connect Telegram')} />
                  <span className="muted small">
                    {t('Scan this with your phone camera. Telegram opens @{bot}; press Start.', {
                      bot: bot ?? '',
                    })}
                  </span>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => void tg.connect()}
                disabled={tg.waiting}
                data-testid="telegram-prompt-connect"
              >
                {tg.waiting ? t('Waiting for Telegram…') : t('Connect Telegram')}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={close}
                data-testid="telegram-prompt-later"
              >
                {t('Not now')}
              </button>
            </>
          )}
        </div>
      </div>
    </OnBody>
  );
}
