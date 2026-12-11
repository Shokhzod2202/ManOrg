'use client';

import { useEffect, useState } from 'react';
import { inTelegram } from './telegram';
import { telegramStatus, useTelegramConnect } from './telegram-connect';
import { ErrorBox } from './ui';
import { useSession } from '../lib/session';
import { t } from '../lib/i18n';

/** "Not now" hides the pop-up on this device for three days. */
const SNOOZE_MS = 3 * 86_400_000;
const keyOf = (userId: string) => `manorg.tgPrompt.${userId}`;

function snoozed(userId: string): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(keyOf(userId)) ?? 0) < SNOOZE_MS;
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
 * offering to connect the bakery bot, so tasks, order changes, deliveries and reminders reach them
 * with the app closed. It shows only when the server has the bot and never inside the Telegram
 * mini app; one tap closes it ("Not now", the backdrop or Escape) and it then stays away on this
 * device for three days. Settings → Telegram does the same.
 */
export function TelegramPrompt() {
  const { me } = useSession();
  const userId = me?.id ?? null;
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const tg = useTelegramConnect(() => {
    void telegramStatus()
      .then((s) => setDone(s.connected))
      .catch(() => undefined);
  });

  useEffect(() => {
    if (!userId || inTelegram() || snoozed(userId)) return;
    let live = true;
    telegramStatus()
      .then((s) => {
        if (live && s.available && !s.connected) setOpen(true);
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
    <div
      className="tg-prompt-layer"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="tg-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tg-prompt-title"
        data-testid="telegram-prompt"
      >
        <div className="sheet-grip" aria-hidden />
        <div className="tg-prompt-icon" aria-hidden>
          ✈️
        </div>
        {done ? (
          <>
            <b id="tg-prompt-title" className="tg-prompt-title">
              {t('Telegram is connected')}
            </b>
            <p className="muted" style={{ margin: 0 }}>
              {t('Your notices now also come to Telegram. Choose which in Settings.')}
            </p>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              {t('Done')}
            </button>
          </>
        ) : (
          <>
            <b id="tg-prompt-title" className="tg-prompt-title">
              {t('Connect Telegram')}
            </b>
            <p className="muted" style={{ margin: 0 }}>
              {t(
                'Get new tasks, order changes, deliveries and reminders in Telegram, even when this app is closed.',
              )}
            </p>
            <ErrorBox error={tg.error} />
            <button
              type="button"
              className="btn"
              onClick={() => void tg.connect()}
              disabled={tg.waiting}
              data-testid="telegram-prompt-connect"
            >
              {tg.waiting ? t('Waiting for Telegram…') : t('Connect Telegram')}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={close}
              data-testid="telegram-prompt-later"
            >
              {t('Not now')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
