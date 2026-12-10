'use client';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { ErrorNote, Loaded } from './ui';
import { get, post } from '../lib/api';
import { intl, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

export interface TextMessage {
  id: string;
  body: string;
  mine: boolean;
  fromClient: boolean;
  senderName: string | null;
  createdAt: string;
}
interface Page {
  items: TextMessage[];
  hasOlder: boolean;
  theyReadAt: string | null;
}

/** New messages are fetched this often while the chat is open. */
const POLL_MS = 5_000;

const timeOf = (iso: string) =>
  new Date(iso).toLocaleString(intl(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  });

/**
 * Decided 2026-12-10 (owner): text messages between a client and a store. `url` lists and sends
 * (`GET`/`POST url`); `readUrl` marks the conversation read. Opening reads it; while open, new
 * messages arrive every few seconds. Messages are never edited or deleted.
 */
export function TextChat({
  url,
  readUrl,
  otherName,
  empty,
  onRead,
}: {
  url: string;
  readUrl: string;
  otherName: string;
  empty: ReactNode;
  onRead?: () => void;
}) {
  const state = useLoad(() => get<Page>(url), [url]);
  const [older, setOlder] = useState<TextMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [body, setBody] = useState('');
  const send = useAction();
  const end = useRef<HTMLDivElement>(null);
  const reload = state.reload;
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  useEffect(() => {
    if (state.data) setHasOlder((h) => h || state.data!.hasOlder);
  }, [state.data]);

  useEffect(() => {
    const read = () =>
      post(readUrl)
        .then(() => onReadRef.current?.())
        .catch(() => undefined);
    void read();
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void reload().then(read);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [readUrl, reload]);

  const count = state.data?.items.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [count]);

  async function loadOlder() {
    const first = older[0] ?? state.data?.items[0];
    if (!first) return;
    const page = await get<Page>(`${url}?before=${encodeURIComponent(first.createdAt)}`);
    setOlder([...page.items, ...older]);
    setHasOlder(page.hasOlder);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text) return;
    const r = await send.run(() => post<TextMessage>(url, { body: text }));
    if (!r) return;
    setBody('');
    void reload();
  }

  return (
    <div className="chat" data-testid="chat">
      <Loaded state={state}>
        {(d) => {
          const all = [...older, ...d.items];
          const lastMine = [...all].reverse().find((m) => m.mine);
          const seen = !!(lastMine && d.theyReadAt && d.theyReadAt >= lastMine.createdAt);
          return (
            <div className="chat-list" aria-live="polite">
              {hasOlder ? (
                <button type="button" className="link" onClick={() => void loadOlder()}>
                  {t('Earlier messages')}
                </button>
              ) : null}
              {all.length ? null : <div className="empty">{empty}</div>}
              {all.map((m) => (
                <div key={m.id} className={`bubble${m.mine ? ' mine' : ''}`} data-testid="message">
                  <span className="bubble-text">{m.body}</span>
                  <span className="bubble-meta">
                    {m.mine ? '' : `${m.senderName ?? otherName} · `}
                    {timeOf(m.createdAt)}
                    {m.id === lastMine?.id && seen ? ` · ${t('Seen')}` : ''}
                  </span>
                </div>
              ))}
              <div ref={end} />
            </div>
          );
        }}
      </Loaded>
      <form className="chat-compose" onSubmit={submit}>
        <textarea
          rows={1}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t('Write a message')}
          aria-label={t('Message')}
          maxLength={1000}
          data-testid="chat-input"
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
          disabled={send.busy || !body.trim()}
          data-testid="chat-send"
        >
          <Icon name="send" size={20} />
        </button>
      </form>
      <ErrorNote error={send.error} />
    </div>
  );
}
