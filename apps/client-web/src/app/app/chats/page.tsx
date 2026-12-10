'use client';
import Link from 'next/link';
import { Icon } from '../../../components/icons';
import { t } from '../../../lib/i18n';
import { useUnread } from '../../../lib/unread';

/** Decided 2026-12-10 (owner): every store the client can write to, newest message first. */
export default function Chats() {
  const { rows, loaded } = useUnread();
  return (
    <div className="stack">
      <header className="top">
        <Link href="/app/stores" className="icon-btn" aria-label={t('Back')}>
          <Icon name="back" />
        </Link>
        <h1>{t('Messages')}</h1>
      </header>
      {!loaded ? (
        <div className="empty">{t('Loading…')}</div>
      ) : rows.length === 0 ? (
        <div className="empty">{t('Join a store to write to it.')}</div>
      ) : (
        <div className="list" data-testid="chat-list">
          {rows.map((r) => (
            <Link
              key={r.storeId}
              href={`/app/stores/${r.storeId}/chat`}
              className="list-row"
              data-testid="chat-row"
            >
              <Icon name="store" />
              <span className="grow" style={{ minWidth: 0 }}>
                <strong>{r.storeName}</strong>
                <span className="muted small chat-preview">
                  {r.last
                    ? `${r.last.mine ? `${t('You')}: ` : ''}${r.last.body}`
                    : t('No messages yet')}
                </span>
              </span>
              {r.unread ? <span className="badge-count">{r.unread}</span> : null}
              <Icon name="right" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
