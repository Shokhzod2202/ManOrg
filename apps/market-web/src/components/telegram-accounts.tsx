'use client';
import { useState } from 'react';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';

/**
 * Decided 2026-12-13 (owner): in the Telegram Mini App, a Telegram connected to more than one
 * account (a store account and a client account) asks which one to open; the other choice is the
 * usual sign-in form. Only accounts already connected to this Telegram are listed.
 */
export function TelegramAccounts() {
  const { telegramAccounts, pickTelegramAccount } = useSession();
  const [busy, setBusy] = useState(false);
  if (!telegramAccounts?.length) return null;
  const pick = async (id: string | null) => {
    setBusy(true);
    try {
      await pickTelegramAccount(id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sheet-wrap tg-prompt-wrap">
      <div
        className="sheet tg-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tg-accounts-title"
        data-testid="telegram-accounts"
      >
        <div className="grab" aria-hidden />
        <strong id="tg-accounts-title" className="tg-prompt-title">
          {t('Which account do you want to open?')}
        </strong>
        <p className="muted" style={{ margin: 0 }}>
          {t('Your Telegram is connected to more than one Haydar account.')}
        </p>
        {telegramAccounts.map((a) => (
          <button key={a.id} type="button" disabled={busy} onClick={() => void pick(a.id)}>
            {t('Continue as {name}', { name: a.email ? `${a.name} (${a.email})` : a.name })}
          </button>
        ))}
        <button type="button" className="ghost" disabled={busy} onClick={() => void pick(null)}>
          {t('Sign in with email instead')}
        </button>
      </div>
    </div>
  );
}
