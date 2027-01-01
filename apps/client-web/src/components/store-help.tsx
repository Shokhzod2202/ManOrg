'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { contactsOf } from '../lib/ai-manager';
import { askToSignIn } from '../lib/guest';
import { t } from '../lib/i18n';
import type { StorePage } from '../lib/types';
import { Icon } from './icons';

/**
 * Owner, 2027-01-01: two buttons under the camera on Scan, where "Type a barcode instead" was: the
 * AI manager, and the store's own people (phone, Telegram, a message).
 */
export function StoreHelp({
  storeId,
  store,
  guest = false,
}: {
  storeId: string;
  /** Null until the store's page is loaded. */
  store: StorePage['store'] | null;
  guest?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const locked = guest
    ? {
        'aria-haspopup': 'dialog' as const,
        onClick: (e: { preventDefault(): void }) => (e.preventDefault(), askToSignIn()),
      }
    : {};
  return (
    <>
      <div className="store-help">
        <Link
          href={`/app/stores/${storeId}/ask?from=scan`}
          className="btn ghost"
          data-testid="ai-manager"
          {...locked}
        >
          <Icon name="bot" size={18} />
          <span>{t('AI manager')}</span>
        </Link>
        <button
          type="button"
          className="ghost"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          data-testid="customer-support"
        >
          <Icon name="headset" size={18} />
          <span>{t('Customer support')}</span>
        </button>
      </div>
      {open ? (
        <SupportSheet
          storeId={storeId}
          store={store}
          guest={guest}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function SupportSheet({
  storeId,
  store,
  guest,
  onClose,
}: {
  storeId: string;
  store: StorePage['store'] | null;
  guest: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  const c = store ? contactsOf(store) : null;
  const row = (icon: ReactNode, title: string, text: string | null) => (
    <>
      <span className="ico">{icon}</span>
      <span className="grow">
        <b>{title}</b>
        {text ? <span className="muted">{text}</span> : null}
      </span>
      <Icon name="right" size={18} />
    </>
  );
  return (
    <div
      className="sheet-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="support-title"
        data-testid="support-sheet"
      >
        <span className="grab" aria-hidden />
        <h2 id="support-title">{t('Customer support')}</h2>
        {store ? <span className="muted">{store.name}</span> : null}
        {c?.phone ? (
          <a className="sheet-row" href={c.phone.href} data-testid="support-phone">
            {row(<Icon name="phone" />, t('Call'), c.phone.text)}
          </a>
        ) : null}
        {c?.telegram ? (
          <a
            className="sheet-row"
            href={c.telegram.href}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="support-telegram"
          >
            {row(<Icon name="send" />, t('Telegram'), c.telegram.text)}
          </a>
        ) : null}
        <Link
          className="sheet-row"
          href={`/app/stores/${storeId}/chat`}
          onClick={(e) => {
            if (!guest) return;
            e.preventDefault();
            onClose();
            askToSignIn();
          }}
          data-testid="support-message"
        >
          {row(<Icon name="chat" />, t('Message in HayPay'), null)}
        </Link>
        <button type="button" className="ghost" onClick={onClose} data-testid="support-close">
          {t('Close')}
        </button>
      </div>
    </div>
  );
}
