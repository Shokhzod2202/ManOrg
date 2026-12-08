'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { del, get, post } from '../lib/api';
import { withBase } from '../lib/base-path';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

interface JoinLink {
  id: string;
  path: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/**
 * Decided 2026-12-07 (owner): the distributor's join link. A store that opens it sees this
 * distributor and asks to buy in one tap, signing up or in first if it has to; the request then
 * waits here to be accepted. One link works at a time; a new link or turning it off stops the old
 * one (stores already connected stay).
 */
export function JoinLinkCard() {
  const state = useLoad(() => get<{ link: JoinLink | null }>('/market/join-link'));
  const act = useAction();
  const [copied, setCopied] = useState(false);
  const link = state.data?.link ?? null;
  const url = link && typeof window !== 'undefined' ? `${window.location.origin}${withBase(link.path)}` : '';

  const make = async (replace: boolean) => {
    if (replace && !window.confirm(t('Make a new link? The current link stops working.'))) return;
    const ok = await act.run(() => post('/market/join-link'));
    if (ok) await state.reload();
  };
  const turnOff = async () => {
    if (!window.confirm(t('Turn the link off? Stores already connected stay connected.'))) return;
    const ok = await act.run(async () => {
      await del('/market/join-link');
      return true;
    });
    if (ok) await state.reload();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      act.setError(t('Copy did not work here. Select the link and copy it.'));
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: t('Order from us'), url });
    } catch {
      /* closed, or sharing is not available: Copy still works */
    }
  };

  if (state.loading && !state.data) return null;
  return (
    <section className="card stack" data-testid="join-link">
      <div>
        <h2 style={{ margin: 0 }}>{t('Join link for stores')}</h2>
        <span className="muted small">
          {t(
            'Send it anywhere: chat, Telegram, a printed note. A store that opens it sees you and asks to buy in one tap. You accept it here, with its price tier and delivery days.',
          )}
        </span>
      </div>
      {link ? (
        <>
          <div className="row">
            <input
              readOnly
              value={url}
              aria-label={t('Join link')}
              onFocus={(e) => e.currentTarget.select()}
              style={{ flex: 1, minWidth: 0 }}
              data-testid="join-url"
            />
            <button type="button" onClick={() => void copy()}>
              {copied ? t('Copied') : t('Copy')}
            </button>
            {typeof navigator !== 'undefined' && 'share' in navigator ? (
              <button type="button" className="ghost" onClick={() => void share()}>
                {t('Share')}
              </button>
            ) : null}
          </div>
          <div className="row wrap">
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() => void make(true)}
            >
              {t('New link')}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() => void turnOff()}
            >
              {t('Turn off')}
            </button>
          </div>
        </>
      ) : (
        <button type="button" disabled={act.busy} onClick={() => void make(false)}>
          {t('Create join link')}
        </button>
      )}
      <ErrorNote error={act.error ?? state.error} />
    </section>
  );
}
