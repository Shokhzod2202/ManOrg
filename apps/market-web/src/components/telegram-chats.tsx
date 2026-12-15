'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { del, get, patch, post } from '../lib/api';
import { mark, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

/**
 * Decided 2026-12-10 (owner): connecting Telegram groups, topics and channels to the store bot,
 * and each chat's delivery messages. Shared by Organization → Telegram groups and channels and,
 * decided 2026-12-15 (owner), by a store's Store settings tab (chats for that store only).
 */
export interface Chat {
  id: string;
  title: string | null;
  topic: boolean;
  kind: 'group' | 'channel';
  deliveryEvents: string[];
  version: number;
  contractor: { id: string; name: string } | null;
}
export interface Chats {
  available: boolean;
  botUsername: string;
  items: Chat[];
}
interface Code {
  code: string;
  command: string;
  addToGroupUrl: string;
  addToChannelUrl?: string;
  channelCommand?: string;
  expiresAt: string;
}
interface Store {
  status: string;
  organization: { id: string; name: string };
}

const EVENTS: [string, string][] = [
  ['delivery.completed', mark('Delivered')],
  ['delivery.confirmed', mark('Confirmed by the store')],
  ['delivery.change_requested', mark('Correction asked')],
  ['delivery.change_approved', mark('Correction approved')],
  ['delivery.change_rejected', mark('Correction declined')],
];
export function Connect({
  bot,
  onDone,
  storeId,
  embedded,
}: {
  bot: string;
  onDone: () => void;
  /** Decided 2026-12-15 (owner): on one store's page the chat is for that store only. */
  storeId?: string;
  /** Inside another card: no card or heading of its own. */
  embedded?: boolean;
}) {
  const stores = useLoad(() =>
    storeId
      ? Promise.resolve({ items: [] as Store[] })
      : get<{ items: Store[] }>('/market/customers'),
  );
  const [picked, setPicked] = useState('');
  const store = storeId ?? picked;
  const [code, setCode] = useState<Code | null>(null);
  const act = useAction();
  const make = () =>
    act.run(async () => {
      setCode(await post<Code>('/telegram-groups/codes', { contractorId: store || null }));
    });
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      act.setError(t('Copy did not work here. Select the text and copy it.'));
    }
  };
  return (
    <section className={embedded ? 'stack' : 'card stack'} data-testid="tg-connect">
      {embedded ? null : <h2>{t('Connect a group or channel')}</h2>}
      <p className="muted small">
        {t('Add @{bot} to the chat, then send the code there. A code works once, for one hour.', {
          bot,
        })}
      </p>
      {storeId ? null : (
        <label>
          {t('Messages about')}
          <select value={store} onChange={(e) => setPicked(e.target.value)} data-testid="tg-store">
            <option value="">{t('Every store')}</option>
            {(stores.data?.items ?? [])
              .filter((s) => s.status === 'approved')
              .map((s) => (
                <option key={s.organization.id} value={s.organization.id}>
                  {s.organization.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <ErrorNote error={act.error} />
      <button type="button" disabled={act.busy} onClick={() => void make()} data-testid="tg-code">
        {t('Make a code')}
      </button>
      {code ? (
        <div className="stack tg-code" data-testid="tg-code-box">
          <a className="small-btn" href={code.addToGroupUrl} target="_blank" rel="noreferrer">
            {t('Add to a group')}
          </a>
          {code.addToChannelUrl ? (
            <>
              <a
                className="small-btn ghost"
                href={code.addToChannelUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t('Add to a channel')}
              </a>
              <p className="muted small">
                {t('In a channel, post this message after adding the bot:')}
              </p>
              <code className="tg-cmd">{code.channelCommand}</code>
              <button
                type="button"
                className="ghost small-btn"
                onClick={() => void copy(code.channelCommand!)}
              >
                {t('Copy')}
              </button>
            </>
          ) : null}
          <p className="muted small">{t('In a group or topic, you can also send:')}</p>
          <code className="tg-cmd">{code.command}</code>
          <div className="row wrap">
            <button
              type="button"
              className="ghost small-btn"
              onClick={() => void copy(code.command)}
            >
              {t('Copy')}
            </button>
            <button type="button" className="ghost small-btn" onClick={onDone}>
              {t('I sent it')}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function ChatRow({ chat, onChanged }: { chat: Chat; onChanged: () => void }) {
  const [events, setEvents] = useState(chat.deliveryEvents);
  const [version, setVersion] = useState(chat.version);
  const act = useAction();
  const toggle = (e: string) =>
    act.run(async () => {
      const next = events.includes(e) ? events.filter((x) => x !== e) : [...events, e];
      const r = await patch<{ deliveryEvents: string[]; version: number }>(
        `/telegram-groups/${chat.id}`,
        { version, deliveryEvents: next },
      );
      setEvents(r.deliveryEvents);
      setVersion(r.version);
    });
  const disconnect = () =>
    act.run(async () => {
      if (!window.confirm(t('Stop posting in this chat?'))) return;
      await del(`/telegram-groups/${chat.id}`);
      onChanged();
    });
  return (
    <div className="tg-chat" data-testid="tg-chat">
      <div className="row between">
        <span>
          <strong>{chat.title ?? t('Telegram chat')}</strong>{' '}
          <span className="muted small">
            {chat.kind === 'channel' ? t('Channel') : chat.topic ? t('Topic') : t('Group')} ·{' '}
            {chat.contractor?.name ?? t('Every store')}
          </span>
        </span>
        <button type="button" className="ghost small-btn" onClick={() => void disconnect()}>
          {t('Disconnect')}
        </button>
      </div>
      <div className="chip-row" role="group" aria-label={t('Delivery messages')}>
        {EVENTS.map(([e, label]) => (
          <button
            key={e}
            type="button"
            className={events.includes(e) ? 'chip on' : 'chip'}
            aria-pressed={events.includes(e)}
            disabled={act.busy}
            onClick={() => void toggle(e)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <ErrorNote error={act.error} />
    </div>
  );
}
