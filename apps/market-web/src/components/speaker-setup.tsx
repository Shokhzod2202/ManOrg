'use client';
import { useState } from 'react';
import { ErrorNote, Loaded } from './ui';
import { get, post } from '../lib/api';
import { withBase } from '../lib/base-path';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

interface Speaker {
  path: string | null;
  notices: { text: string; locale: string }[];
  noticeMinutes: number;
  version: number;
}

/**
 * Decided 2026-12-18 (owner): Handheld checkout → Set up → Transfer speaker. The admin makes the
 * link, copies or opens it on the store computer; no sign-in is needed there. Make new link
 * stops the old one; Turn off stops the page.
 */
export function SpeakerSetup() {
  const state = useLoad(() => get<Speaker>('/checkout/speaker'));
  const act = useAction();
  const [copied, setCopied] = useState(false);
  const [s, setS] = useState<Speaker | null>(null);
  const data = s ?? state.data;
  const url =
    data?.path && typeof window !== 'undefined'
      ? `${window.location.origin}${withBase(data.path)}`
      : '';

  const call = async (path: string) => {
    const r = await act.run(() => post<Speaker>(path));
    if (r) setS(r);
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

  return (
    <div className="card stack" data-testid="speaker-setup">
      <h2 style={{ margin: 0 }}>{t('Transfer speaker')}</h2>
      <span className="muted small">
        {t(
          'A page for a computer in the store. It thanks each customer aloud, in the language of their app, when their bank transfer is received, and reads your notices in between. Open the link there; no sign-in needed. Best in Microsoft Edge.',
        )}
      </span>
      <Loaded state={state}>
        {() =>
          url ? (
            <>
              <input readOnly value={url} onFocus={(e) => e.target.select()} />
              <div className="row wrap">
                <button type="button" onClick={() => void copy()}>
                  {copied ? t('Copied') : t('Copy')}
                </button>
                <a className="btn ghost" href={url} target="_blank" rel="noreferrer">
                  {t('Open')}
                </a>
                <button
                  type="button"
                  className="ghost"
                  disabled={act.busy}
                  onClick={() => void call('/checkout/speaker/link')}
                >
                  {t('Make new link')}
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={act.busy}
                  onClick={() => void call('/checkout/speaker/link/off')}
                >
                  {t('Turn off')}
                </button>
              </div>
              <span className="muted small">
                {t(
                  'Anyone with the link hears payments. Make new link if it was shared by mistake.',
                )}
              </span>
            </>
          ) : (
            <button
              type="button"
              data-testid="speaker-make"
              disabled={act.busy}
              onClick={() => void call('/checkout/speaker/link')}
            >
              {t('Make speaker link')}
            </button>
          )
        }
      </Loaded>
      <ErrorNote error={act.error} />
    </div>
  );
}
