'use client';
import Link from 'next/link';
import { Icon } from './icons';
import { get } from '../lib/api';
import { t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';

export interface SharedList {
  id: string;
  status: 'offered' | 'active';
  store: { id: string; name: string };
  supplierName: string;
  archived: boolean;
  itemCount: number;
  openOrders: number;
}

/**
 * Decided 2026-12-29 (owner, issue 167): lists that stores keep of this distributor's products and
 * shared with it. Shown on Stores only when there is one.
 */
export function SharedLists() {
  const items = useLoad(() => get<{ items: SharedList[] }>('/market/shared-lists')).data?.items;
  if (!items?.length) return null;
  return (
    <section className="stack" data-testid="shared-lists">
      <h2 style={{ margin: 0 }}>{t('Lists you look after')}</h2>
      <div className="list">
        {items.map((l) => (
          <Link key={l.id} className="list-row" href={`/app/customers/shared/${l.id}`}>
            <span className="grow stack" style={{ gap: 2 }}>
              <b>{l.store.name}</b>
              <span className="muted small">
                {t('{n} items', { n: l.itemCount })}
                {l.openOrders ? ` · ${t('{n} open orders', { n: l.openOrders })}` : ''}
              </span>
            </span>
            {l.status === 'offered' ? <span className="pill">{t('Answer')}</span> : null}
            <Icon name="right" size={20} />
          </Link>
        ))}
      </div>
    </section>
  );
}
