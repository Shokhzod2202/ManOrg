'use client';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { ErrorNote, Loaded } from './ui';
import { get, post } from '../lib/api';
import { intl, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { localDate } from '../lib/dates';

interface Message {
  id: string;
  mine: boolean;
  senderName: string | null;
  body: string;
  imageUrl: string | null;
  createdAt: string;
}
interface Page {
  items: Message[];
  hasOlder: boolean;
  lastReadAt: string | null;
}

/** New messages are fetched this often while the chat is open. */
const POLL_MS = 15_000;

const timeOf = (iso: string) =>
  localDate(new Date(iso), intl(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  });

/**
 * Decided 2026-12-08 (owner): a chat between a store and one supplier, text and photos. Both
 * sides' admins see it; the other side is notified. Messages are never edited or deleted.
 */
export function Chat({ partnerId, partnerName }: { partnerId: string; partnerName: string }) {
  const state = useLoad(() => get<Page>(`/market/partners/${partnerId}/messages`), [partnerId]);
  const [older, setOlder] = useState<Message[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState<{ imageKey: string; imageUrl: string } | null>(null);
  const send = useAction();
  const upload = useAction();
  const end = useRef<HTMLDivElement>(null);
  const reload = state.reload;

  useEffect(() => {
    if (state.data) setHasOlder((h) => h || state.data!.hasOlder);
  }, [state.data]);

  // Opening the chat reads it; while open, new messages arrive every few seconds.
  useEffect(() => {
    void post(`/market/partners/${partnerId}/messages/read`).catch(() => undefined);
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void reload().then(() =>
        post(`/market/partners/${partnerId}/messages/read`).catch(() => undefined),
      );
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [partnerId, reload]);

  const count = state.data?.items.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [count]);

  async function loadOlder() {
    const first = older[0] ?? state.data?.items[0];
    if (!first) return;
    const page = await get<Page>(
      `/market/partners/${partnerId}/messages?before=${encodeURIComponent(first.createdAt)}`,
    );
    setOlder([...page.items, ...older]);
    setHasOlder(page.hasOlder);
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.set('file', file);
    const r = await upload.run(() =>
      post<{ imageKey: string; imageUrl: string }>('/market/chat-images', form),
    );
    if (r) setPhoto(r);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() && !photo) return;
    const r = await send.run(() =>
      post<Message>(`/market/partners/${partnerId}/messages`, {
        body: body.trim(),
        imageKey: photo?.imageKey ?? null,
      }),
    );
    if (!r) return;
    setBody('');
    setPhoto(null);
    void reload();
  }

  return (
    <div className="chat" data-testid="chat">
      <Loaded state={state}>
        {(d) => {
          const all = [...older, ...d.items];
          return (
            <div className="chat-list" aria-live="polite">
              {hasOlder ? (
                <button type="button" className="link" onClick={() => void loadOlder()}>
                  {t('Earlier messages')}
                </button>
              ) : null}
              {all.length ? null : (
                <div className="empty">
                  {t('No messages yet. Ask {name} anything about orders, prices or deliveries.', {
                    name: partnerName,
                  })}
                </div>
              )}
              {all.map((m) => (
                <div key={m.id} className={`bubble${m.mine ? ' mine' : ''}`} data-testid="message">
                  {m.imageUrl ? (
                    <a href={m.imageUrl} target="_blank" rel="noreferrer">
                      <img src={m.imageUrl} alt={t('Photo')} loading="lazy" />
                    </a>
                  ) : null}
                  {m.body ? <span className="bubble-text">{m.body}</span> : null}
                  <span className="bubble-meta">
                    {m.mine ? '' : `${m.senderName ?? partnerName} · `}
                    {timeOf(m.createdAt)}
                  </span>
                </div>
              ))}
              <div ref={end} />
            </div>
          );
        }}
      </Loaded>
      <form className="chat-compose" onSubmit={submit}>
        {photo ? (
          <span className="chat-photo">
            <img src={photo.imageUrl} alt="" />
            <button
              type="button"
              className="link"
              aria-label={t('Remove photo')}
              onClick={() => setPhoto(null)}
            >
              ✕
            </button>
          </span>
        ) : null}
        <label className="icon-btn" aria-label={t('Add a photo')}>
          <Icon name="camera" size={22} />
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        <textarea
          rows={1}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={upload.busy ? t('Uploading…') : t('Write a message')}
          aria-label={t('Message')}
          maxLength={2000}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          className="icon-btn send-btn"
          aria-label={t('Send')}
          disabled={send.busy || upload.busy || (!body.trim() && !photo)}
        >
          <Icon name="send" size={20} />
        </button>
      </form>
      <ErrorNote error={send.error ?? upload.error} />
    </div>
  );
}

/** How many messages from one partner are unread; 0 while nobody is there (null). */
export function useChatUnread(partnerId: string | null) {
  const chats = useLoad(
    () =>
      partnerId
        ? get<{ items: { partnerId: string; unread: number }[] }>('/market/chats').catch(() => null)
        : Promise.resolve(null),
    [partnerId],
  );
  return {
    unread: chats.data?.items.find((c) => c.partnerId === partnerId)?.unread ?? 0,
    reload: () => void chats.reload(),
  };
}
