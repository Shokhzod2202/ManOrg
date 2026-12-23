'use client';
import { useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import { ErrorNote } from './ui';
import { get, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

/**
 * Decided 2026-12-22 (owner): a store connects a Telegram group or topic it shares with one of its
 * Manual suppliers. The store bot then posts every order for that supplier there (new, changed,
 * cancelled), with the order link where the supplier marks what is missing and their prices.
 */
interface SupplierChats {
  available: boolean;
  botUsername: string;
  items: { id: string; title: string | null; topic: boolean }[];
}
interface Code {
  command: string;
  addToGroupUrl: string;
  expiresAt: string;
}

export function SupplierTelegram({ supplierId }: { supplierId: string }) {
  const base = `/market/custom-suppliers/${supplierId}/telegram`;
  const chats = useLoad(() => get<SupplierChats>(base), [supplierId]);
  const [code, setCode] = useState<Code | null>(null);
  const [stopping, setStopping] = useState<SupplierChats['items'][number] | null>(null);
  const act = useAction();
  const d = chats.data;
  if (!d) return null;

  const make = () =>
    act.run(async () => {
      setCode(await post<Code>(`${base}/codes`));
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
        <div key={c.id} className="row between" data-testid="supplier-telegram-chat">
          <span>
            <strong>{c.title ?? t('Telegram chat')}</strong>{' '}
            <span className="muted small">{c.topic ? t('Topic') : t('Group')}</span>
          </span>
          <button type="button" className="ghost small-btn" onClick={() => setStopping(c)}>
            {t('Disconnect')}
          </button>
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
        <button
          type="button"
          className={d.items.length ? 'ghost small-btn' : 'small-btn'}
          disabled={act.busy}
          onClick={() => void make()}
          data-testid="supplier-telegram-connect"
        >
          {d.items.length ? t('Connect another group') : t('Connect a Telegram group')}
        </button>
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
