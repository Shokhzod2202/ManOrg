'use client';
import { useEffect, useRef, useState } from 'react';
import { ApiError, del, get, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';
import { Qr } from './qr';
import { ErrorNote } from './ui';

interface Status {
  available: boolean;
  connected: boolean;
  username?: string | null;
  botUsername?: string | null;
}

const DISMISSED = 'haydar.telegram-prompt';
const POLL_MS = 3000;
const POLL_TRIES = 100; // five minutes of checking; the code itself lasts 15

/** A phone opens Telegram straight away; a computer shows a QR code to scan with the phone. */
function onPhone(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

const message = (e: unknown) =>
  e instanceof ApiError ? e.message : t('Something went wrong. Try again.');

/**
 * Decided 2026-12-10 (Shokhzod): clients get store notices (transfer approved, refund decided,
 * a reply in chat, points) from the store bot. Connecting makes a one-time link: a phone opens
 * it, a computer shows it as a QR code. Either way the page checks until the chat is connected.
 */
function useTelegram() {
  const st = useLoad(() => get<Status>('/me/telegram/store'));
  const [err, setErr] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  async function connect() {
    setErr(null);
    const phone = onPhone();
    // Open the window first so phone browsers do not block it, then point it at the bot.
    const win = phone ? window.open('', '_blank') : null;
    try {
      const link = await post<{ url: string }>('/me/telegram/store/link');
      if (phone) {
        if (win) win.location.href = link.url;
        else window.location.href = link.url;
      } else setQr(link.url);
      setWaiting(true);
      for (let i = 0; i < POLL_TRIES && live.current; i += 1) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        if ((await get<Status>('/me/telegram/store')).connected) break;
      }
    } catch (e) {
      win?.close();
      setErr(message(e));
    } finally {
      if (live.current) {
        setWaiting(false);
        setQr(null);
        void st.reload();
      }
    }
  }

  async function disconnect() {
    setErr(null);
    try {
      await del('/me/telegram/store');
    } catch (e) {
      setErr(message(e));
    }
    void st.reload();
  }

  return { st, err, qr, waiting, connect, disconnect };
}

function ConnectBody({ tg, status }: { tg: ReturnType<typeof useTelegram>; status: Status }) {
  return (
    <div className="stack">
      {tg.qr ? (
        <div className="stack center">
          <Qr text={tg.qr} size={200} label={t('QR code to connect Telegram')} />
          <span className="muted small">
            {t('Scan this with your phone camera. Telegram opens @{bot}; press Start.', {
              bot: status.botUsername ?? '',
            })}
          </span>
        </div>
      ) : null}
      <button onClick={() => void tg.connect()} disabled={tg.waiting}>
        {tg.waiting ? t('Waiting for Telegram…') : t('Connect Telegram')}
      </button>
      {!tg.qr ? (
        <span className="muted small">
          {t('Telegram opens @{bot}. Press Start there and come back.', {
            bot: status.botUsername ?? '',
          })}
        </span>
      ) : null}
    </div>
  );
}

/** Settings: connect, or see the connected chat and disconnect. */
export function TelegramCard() {
  const tg = useTelegram();
  const d = tg.st.data;
  if (!d || !d.available) return null;
  return (
    <section className="card stack" data-testid="telegram">
      <h2>{t('Telegram')}</h2>
      <ErrorNote error={tg.err} />
      {d.connected ? (
        <div className="row between">
          <span className="pill ok">
            {t('Connected')}
            {d.username ? ` @${d.username}` : ''}
          </span>
          <button className="ghost" onClick={() => void tg.disconnect()}>
            {t('Disconnect')}
          </button>
        </div>
      ) : (
        <>
          <span className="muted">
            {t(
              'Get a message when your transfer is approved, the store replies, or you get points.',
            )}
          </span>
          <ConnectBody tg={tg} status={d} />
        </>
      )}
    </section>
  );
}

/**
 * After sign-up and after joining a store: one offer to get updates in Telegram. It shows only
 * when the server has the bot and the chat is not connected, and "Not now" hides it for good on
 * this device (it stays in Settings).
 */
export function TelegramPrompt() {
  const tg = useTelegram();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(DISMISSED) === '1');
    } catch {
      setHidden(false);
    }
  }, []);
  const d = tg.st.data;
  if (hidden || !d || !d.available || d.connected) return null;
  return (
    <section className="card stack" data-testid="telegram-prompt">
      <h2>{t('Get updates in Telegram')}</h2>
      <span className="muted">
        {t('Get a message when your transfer is approved, the store replies, or you get points.')}
      </span>
      <ErrorNote error={tg.err} />
      <ConnectBody tg={tg} status={d} />
      <button
        className="ghost"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem(DISMISSED, '1');
          } catch {
            // Private window: it hides for this visit only.
          }
        }}
      >
        {t('Not now')}
      </button>
    </section>
  );
}
