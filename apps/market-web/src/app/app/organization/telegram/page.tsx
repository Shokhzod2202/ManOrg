'use client';
import { useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../../components/ui';
import { del, get, patch, post, put } from '../../../../lib/api';
import { mark, t } from '../../../../lib/i18n';
import { useAction, useLoad } from '../../../../lib/use-load';

interface Chat {
  id: string;
  title: string | null;
  topic: boolean;
  kind: 'group' | 'channel';
  deliveryEvents: string[];
  version: number;
  contractor: { id: string; name: string } | null;
}
interface Chats {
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
interface Schedule {
  version: number;
  enabled: boolean;
  linkIds: string[];
  weekdays: number[];
  time: string;
  lastRunOn: string | null;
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
const DAYS = [
  mark('Sun'),
  mark('Mon'),
  mark('Tue'),
  mark('Wed'),
  mark('Thu'),
  mark('Fri'),
  mark('Sat'),
];

/**
 * Decided 2026-12-10 (owner): a distributor connects Telegram groups, topics and channels to the
 * store bot. Each chat chooses which delivery messages it gets; the catalog is posted there on a
 * schedule or at once.
 */
export default function TelegramChatsPage() {
  const chats = useLoad(() => get<Chats>('/telegram-groups'));
  return (
    <div className="stack" data-testid="telegram-chats">
      <PageHead
        title={t('Telegram groups and channels')}
        sub={t('Delivery messages and your catalog, posted where your stores read.')}
      />
      <Loaded state={chats}>
        {(c) => (
          <>
            {!c.available ? (
              <p className="notice warn">{t('Telegram is not set up on this server yet.')}</p>
            ) : (
              <Connect bot={c.botUsername} onDone={() => void chats.reload()} />
            )}
            <section className="card stack" data-testid="tg-chats">
              <h2>{t('Connected chats')}</h2>
              {c.items.length === 0 ? (
                <p className="muted">{t('No chat is connected yet.')}</p>
              ) : (
                c.items.map((chat) => (
                  <ChatRow key={chat.id} chat={chat} onChanged={() => void chats.reload()} />
                ))
              )}
            </section>
            {c.items.length ? <CatalogSchedule chats={c.items} /> : null}
          </>
        )}
      </Loaded>
    </div>
  );
}

function Connect({ bot, onDone }: { bot: string; onDone: () => void }) {
  const stores = useLoad(() => get<{ items: Store[] }>('/market/customers'));
  const [store, setStore] = useState('');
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
    <section className="card stack" data-testid="tg-connect">
      <h2>{t('Connect a group or channel')}</h2>
      <p className="muted small">
        {t('Add @{bot} to the chat, then send the code there. A code works once, for one hour.', {
          bot,
        })}
      </p>
      <label>
        {t('Messages about')}
        <select value={store} onChange={(e) => setStore(e.target.value)} data-testid="tg-store">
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

function ChatRow({ chat, onChanged }: { chat: Chat; onChanged: () => void }) {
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

function CatalogSchedule({ chats }: { chats: Chat[] }) {
  const state = useLoad(() => get<Schedule>('/telegram-groups/catalog-schedule'));
  return (
    <Loaded state={state}>
      {(s) => <ScheduleForm key={s.version} s={s} chats={chats} onSaved={state.setData} />}
    </Loaded>
  );
}

function ScheduleForm({
  s,
  chats,
  onSaved,
}: {
  s: Schedule;
  chats: Chat[];
  onSaved: (s: Schedule) => void;
}) {
  const [enabled, setEnabled] = useState(s.enabled);
  const [linkIds, setLinkIds] = useState(
    s.linkIds.length ? s.linkIds : chats.filter((c) => !c.contractor).map((c) => c.id),
  );
  const [weekdays, setWeekdays] = useState(s.weekdays.length ? s.weekdays : [1, 4]);
  const [time, setTime] = useState(s.time);
  const [posted, setPosted] = useState<string | null>(null);
  const act = useAction();
  const flip = <T,>(list: T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const save = () =>
    act.run(async () => {
      onSaved(
        await put<Schedule>('/telegram-groups/catalog-schedule', {
          version: s.version,
          enabled,
          linkIds,
          weekdays,
          time,
        }),
      );
    });
  const now = () =>
    act.run(async () => {
      const r = await post<{ chats: number; products: number; pictures: number }>(
        '/telegram-groups/catalog-schedule/post-now',
        { linkIds },
      );
      setPosted(
        t('Sent to {chats} chats: {products} products, {pictures} pictures.', {
          chats: r.chats,
          products: r.products,
          pictures: r.pictures,
        }),
      );
    });
  return (
    <section className="card stack" data-testid="tg-catalog">
      <h2>{t('Catalog posts')}</h2>
      <p className="muted small">
        {t('Pictures with names and prices, then the full list with your catalog link.')}
      </p>
      <label className="switch-row">
        <span>{t('Post on a schedule')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          data-testid="tg-catalog-on"
        />
      </label>
      <div className="chip-row" role="group" aria-label={t('Where')}>
        {chats.map((c) => (
          <button
            key={c.id}
            type="button"
            className={linkIds.includes(c.id) ? 'chip on' : 'chip'}
            aria-pressed={linkIds.includes(c.id)}
            onClick={() => setLinkIds(flip(linkIds, c.id))}
          >
            {c.title ?? t('Telegram chat')}
          </button>
        ))}
      </div>
      <div className="chip-row" role="group" aria-label={t('Days')}>
        {DAYS.map((d, i) => (
          <button
            key={d}
            type="button"
            className={weekdays.includes(i) ? 'chip on' : 'chip'}
            aria-pressed={weekdays.includes(i)}
            onClick={() => setWeekdays(flip(weekdays, i))}
          >
            {t(d)}
          </button>
        ))}
      </div>
      <label>
        {t('Time')}
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      {s.lastRunOn ? (
        <p className="muted small">{t('Last posted on {date}', { date: s.lastRunOn })}</p>
      ) : null}
      <ErrorNote error={act.error} />
      {posted ? <p className="notice ok">{posted}</p> : null}
      <div className="row wrap">
        <button
          type="button"
          disabled={act.busy}
          onClick={() => void save()}
          data-testid="tg-catalog-save"
        >
          {t('Save')}
        </button>
        <button
          type="button"
          className="ghost"
          disabled={act.busy || !linkIds.length}
          onClick={() => void now()}
          data-testid="tg-catalog-now"
        >
          {t('Post now')}
        </button>
      </div>
    </section>
  );
}
