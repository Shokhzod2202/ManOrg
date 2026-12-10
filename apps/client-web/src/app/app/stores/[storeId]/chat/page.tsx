'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Icon } from '../../../../../components/icons';
import { TextChat } from '../../../../../components/text-chat';
import { get } from '../../../../../lib/api';
import { t } from '../../../../../lib/i18n';
import { refreshUnread } from '../../../../../lib/unread';
import { useLoad } from '../../../../../lib/use-load';

/**
 * Decided 2026-12-10 (owner): the client writes to a store they joined and reads the answers.
 * Text only; the store answers as the store.
 */
export default function StoreChat() {
  const { storeId } = useParams<{ storeId: string }>();
  const store = useLoad(
    () => get<{ store: { id: string; name: string } }>(`/client/stores/${storeId}/messages`),
    [storeId],
  );
  const name = store.data?.store.name ?? '';
  return (
    <div className="stack">
      <header className="top">
        <Link href={`/app/stores/${storeId}`} className="icon-btn" aria-label={t('Back')}>
          <Icon name="back" />
        </Link>
        <h1>{name || t('Messages')}</h1>
      </header>
      <TextChat
        url={`/client/stores/${storeId}/messages`}
        readUrl={`/client/stores/${storeId}/messages/read`}
        otherName={name}
        onRead={refreshUnread}
        empty={t('Ask {name} anything: a product, opening hours, your order.', {
          name: name || t('the store'),
        })}
      />
    </div>
  );
}
