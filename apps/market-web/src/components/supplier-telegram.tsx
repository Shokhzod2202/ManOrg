'use client';
import { useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import { ErrorNote } from './ui';
import { get, patch, post } from '../lib/api';
import { getLocale, type Locale, LOCALES, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

/**
 * Decided 2026-12-22 (owner): a store connects a Telegram group or topic it shares with one of its
 * Manual suppliers. The store bot then posts every order for that supplier there (new, changed,
 * cancelled), with the order link where the supplier marks what is missing and their prices.
 * Decided 2026-12-26 (owner): each connected chat has its own language, chosen when connecting and
 * changed here at any time, because suppliers speak different ones.
 */
interface SupplierChats {
  available: boolean;
  botUsername: string;
  items: { id: string; title: string | null; topic: boolean; locale: Locale; version: number }[];
}
interface Code {
  command: string;
  addToGroupUrl: string;
  expiresAt: string;
}

const nameOf = (l: Locale) => LOCALES.find((x) => x.id === l)?.label ?? l;

function ChatLanguage({
  value,
  text = t('Language of messages'),
  label,
  disabled,
  onChange,
  testId,
}: {
  value: Locale;
  text?: string;
  /** Names the chat for screen readers when there are several. */
  label?: string;
  disabled?: boolean;
  onChange: (l: Locale) => void;
  testId: string;
}) {
  return (
    <label className="row between tg-lang">
      <span className="muted small">{text}</span>
      <select
        value={value}
        disabled={disabled}
        aria-label={label ? `${text}: ${label}` : undefined}
        onChange={(e) => onChange(e.target.value as Locale)}
        data-testid={testId}
      >
        {LOCALES.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SupplierTelegram({ supplierId }: { supplierId: string }) {
  const base = `/market/custom-suppliers/${supplierId}/telegram`;
  const chats = useLoad(() => get<SupplierChats>(base), [supplierId]);
  const [code, setCode] = useState<Code | null>(null);
  const [stopping, setStopping] = useState<SupplierChats['items'][number] | null>(null);
  /** The language for the next group: this supplier's last one, else the person's own. */
  const [picked, setPicked] = useState<Locale | null>(null);
  const [changed, setChanged] = useState<{ id: string; locale: Locale } | null>(null);
  const act = useAction();
  const d = chats.data;
  if (!d) return null;
  const next = picked ?? d.items[0]?.locale ?? getLocale();

  const make = () =>
    act.run(async () => {
      setCode(await post<Code>(`${base}/codes`, { locale: next }));
    });
  const speak = (c: SupplierChats['items'][number], locale: Locale) =>
    act.run(async () => {
      setChanged(null);
      await patch(`${base}/${c.id}`, { version: c.version, locale });
      await chats.reload();
      setChanged({ id: c.id, locale });
    });
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      act.setError(t('Copy did not work here. Select the text and copy it.'));
    }
  };
  const stop = (id: string) =>
    act.run(async () => {
      await post(`${base}/${id}/disconnect`);
      setStopping(null);
      void chats.reload();
    });

  return (
    <section className="card stack" data-testid="supplier-telegram">
      <h2 style={{ margin: 0 }}>{t('Telegram group')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {d.items.length
          ? t('Each order to this supplier is posted here, with the order link.')
          : t(
              'Connect the group or topic you share with this supplier. Each order is posted there, with the order link.',
            )}
      </p>
      {d.items.map((c) => (
        <div key={c.id} className="stack tg-chat" data-testid="supplier-telegram-chat">
          <div className="row between">
            <span>
              <strong>{c.title ?? t('Telegram chat')}</strong>{' '}
              <span className="muted small">{c.topic ? t('Topic') : t('Group')}</span>
            </span>
            <button type="button" className="ghost small-btn" onClick={() => setStopping(c)}>
              {t('Disconnect')}
            </button>
          </div>
          <ChatLanguage
            value={c.locale}
            label={c.title ?? undefined}
            disabled={act.busy}
            onChange={(l) => void speak(c, l)}
            testId="supplier-telegram-language"
          />
          {changed?.id === c.id ? (
            <p className="small tg-lang-saved" role="status">
              {t('Saved. The next orders are posted in this language: {language}', {
                language: nameOf(changed.locale),
              })}
            </p>
          ) : null}
        </div>
      ))}
      <ErrorNote error={act.error} />
      {!d.available ? (
        <p className="muted small">{t('Telegram is not set up on this server yet.')}</p>
      ) : code ? (
        <div className="stack tg-code" data-testid="supplier-telegram-code">
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              'Add @{bot} to the group, then send this in the topic for orders. It works once, for one hour.',
              {
                bot: d.botUsername,
              },
            )}
          </p>
          <a className="btn" href={code.addToGroupUrl} target="_blank" rel="noreferrer">
            {t('Add to a group')}
          </a>
          <code className="tg-cmd">{code.command}</code>
          <div className="row wrap">
            <button
              type="button"
              className="ghost small-btn"
              onClick={() => void copy(code.command)}
            >
              {t('Copy')}
            </button>
            <button
              type="button"
              className="ghost small-btn"
              onClick={() => {
                setCode(null);
                void chats.reload();
              }}
            >
              {t('I sent it')}
            </button>
          </div>
        </div>
      ) : (
        <div className="stack tg-new">
          <ChatLanguage
            value={next}
            text={d.items.length ? t('Language of the new group') : undefined}
            onChange={setPicked}
            testId="supplier-telegram-new-language"
          />
          <button
            type="button"
            className={d.items.length ? 'ghost small-btn' : 'small-btn'}
            disabled={act.busy}
            onClick={() => void make()}
            data-testid="supplier-telegram-connect"
          >
            {d.items.length ? t('Connect another group') : t('Connect a Telegram group')}
          </button>
        </div>
      )}
      {stopping ? (
        <ConfirmDialog
          title={t('Stop posting orders here?')}
          line={stopping.title ?? t('Telegram chat')}
          detail={t('Orders stay in Haydar. You can connect the group again later.')}
          confirmLabel={t('Disconnect')}
          busy={act.busy}
          onConfirm={() => void stop(stopping.id)}
          onCancel={() => setStopping(null)}
        />
      ) : null}
    </section>
  );
}
