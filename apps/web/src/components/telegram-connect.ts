'use client';

import { useEffect, useRef, useState } from 'react';
import { type ApiError, get, post, type Schemas } from '../lib/api';

export type TelegramStatus = Schemas['TelegramStatus'];

export const telegramStatus = () => get<TelegramStatus>('/me/telegram', { org: null });

/**
 * Connecting the bakery bot, shared by Settings → Telegram and the Today pop-up: a one-time link
 * opens Telegram, then the status is checked every few seconds (for two minutes) while the person
 * presses Start there.
 */
export function useTelegramConnect(onDone: () => void) {
  const [error, setError] = useState<ApiError | null>(null);
  const [waiting, setWaiting] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  async function connect() {
    setError(null);
    // Open the window first so phone browsers do not block it, then point it at the bot.
    const win = window.open('', '_blank');
    try {
      const link = await post<Schemas['TelegramLink']>('/me/telegram/link', undefined, {
        org: null,
      });
      if (win) win.location.href = link.url;
      else window.location.href = link.url;
      setWaiting(true);
      for (let i = 0; i < 40 && live.current; i += 1) {
        await new Promise((r) => setTimeout(r, 3000));
        if ((await telegramStatus()).connected) break;
      }
    } catch (e) {
      win?.close();
      setError(e as ApiError);
    } finally {
      if (live.current) {
        setWaiting(false);
        onDone();
      }
    }
  }

  return { connect, error, setError, waiting };
}
