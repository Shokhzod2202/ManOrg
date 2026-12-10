'use client';
import { useEffect, useRef, useState } from 'react';
import { ApiError, get, post } from '../lib/api';
import { t } from '../lib/i18n';

export interface TelegramStatus {
  available: boolean;
  connected: boolean;
  username?: string | null;
  botUsername?: string | null;
}

export const telegramStatus = () => get<TelegramStatus>('/me/telegram/store', { org: null });

/** A phone opens Telegram straight away; a computer shows a QR code to scan with the phone. */
function onPhone(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Connecting the store bot, shared by Settings and the Today pop-up: a one-time link opens
 * Telegram on a phone or shows as a QR code on a computer, then the status is checked every few
 * seconds (for five minutes) until the chat is connected.
 */
export function useTelegramConnect(onDone: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  async function connect() {
    setError(null);
    const phone = onPhone();
    // Open the window first so phone browsers do not block it, then point it at the bot.
    const win = phone ? window.open('', '_blank') : null;
    try {
      const link = await post<{ url: string }>('/me/telegram/store/link', undefined, {
        org: null,
      });
      if (phone) {
        if (win) win.location.href = link.url;
        else window.location.href = link.url;
      } else setQr(link.url);
      setWaiting(true);
      for (let i = 0; i < 100 && live.current; i += 1) {
        await new Promise((r) => setTimeout(r, 3000));
        if ((await telegramStatus()).connected) break;
      }
    } catch (e) {
      win?.close();
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
    } finally {
      if (live.current) {
        setWaiting(false);
        setQr(null);
        onDone();
      }
    }
  }

  return { connect, error, setError, waiting, qr };
}
