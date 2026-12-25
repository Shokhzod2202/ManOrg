'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, del, get, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';
import { Qr } from './qr';
import { ErrorNote } from './ui';

interface Status {
  available: boolean;
  connected: boolean;
  username?: string | null;
  botUsername?: string | null;
}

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
 * Decided 2026-12-25 (owner): "Not now" (or ✕, the backdrop, Escape) hides the Telegram offer on
 * this device for seven days, per person. It was three days for the pop-up and for good for the
 * welcome card.
 */
const SNOOZE_MS = 7 * 86_400_000;
const snoozeKey = (userId: string) => `haydar-client:tg-prompt:${userId}`;

function snoozed(userId: string): boolean {
  try {
    const at = Number(localStorage.getItem(snoozeKey(userId)) ?? 0);
    return Date.now() - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

function snooze(userId: string): void {
  try {
    localStorage.setItem(snoozeKey(userId), String(Date.now()));
  } catch {
    // Storage blocked: it simply shows again next time.
  }
}

/**
 * Decided 2026-12-11 (owner): as in the store and Bakery apps, a client whose Telegram is not
 * connected gets a pop-up on the home (scan) screen offering to connect the store bot. It shows
 * only when the server has the bot, reads the status fresh (never a cached copy), closes with one
 * tap ("Not now", ✕, the backdrop or Escape) and then stays away on this device for seven days.
 * Settings → Telegram does the same. It is drawn on the page body, not inside the scrolling page:
 * on iPhone the scroller is its own layer, so the bottom tabs covered the sheet and its "Not now".
 */
export function TelegramPopup() {
  const { me } = useSession();
  const userId = me?.id ?? null;
  const tg = useTelegram();
  const [open, setOpen] = useState(false);
  const [bot, setBot] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const done = tried && !tg.waiting && tg.st.data?.connected === true;

  useEffect(() => {
    if (!userId || snoozed(userId)) return;
    let live = true;
    get<Status>('/me/telegram/store')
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

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="tg-pop-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="tg-pop stack"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tg-pop-title"
        data-testid="telegram-popup"
      >
        {!done ? (
          <button
            type="button"
            className="ghost tg-pop-close"
            onClick={close}
            aria-label={t('Not now')}
            data-testid="telegram-popup-close"
          >
            ✕
          </button>
        ) : null}
        <div className="tg-pop-icon" aria-hidden>
          ✈️
        </div>
        {done ? (
          <>
            <strong id="tg-pop-title" className="tg-pop-title">
              {t('Telegram is connected')}
            </strong>
            <span className="muted">{t('Store notices now also come to you in Telegram.')}</span>
            <button type="button" onClick={() => setOpen(false)}>
              {t('Done')}
            </button>
          </>
        ) : (
          <>
            <strong id="tg-pop-title" className="tg-pop-title">
              {t('Get updates in Telegram')}
            </strong>
            <span className="muted">
              {t(
                'Get a message when your transfer is approved, the store replies, or you get points.',
              )}
            </span>
            <ErrorNote error={tg.err} />
            <ConnectBody
              tg={{
                ...tg,
                connect: async () => {
                  setTried(true);
                  await tg.connect();
                },
              }}
              status={{ available: true, connected: false, botUsername: bot }}
            />
            <button
              type="button"
              className="ghost"
              onClick={close}
              data-testid="telegram-popup-later"
            >
              {t('Not now')}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * On the welcome screen (no store yet): one offer to get updates in Telegram. It shows only
 * when the server has the bot and the chat is not connected, and "Not now" hides it on this
 * device for seven days, the same pause as the home screen's pop-up (it stays in Settings).
 */
export function TelegramPrompt() {
  const { me } = useSession();
  const userId = me?.id ?? null;
  const tg = useTelegram();
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    setHidden(userId ? snoozed(userId) : false);
  }, [userId]);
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
          if (userId) snooze(userId);
        }}
      >
        {t('Not now')}
      </button>
    </section>
  );
}
