'use client';
import Link from 'next/link';
import { Welcome } from '../../../components/welcome';
import { Icon } from '../../../components/icons';
import { Loaded } from '../../../components/ui';
import { get } from '../../../lib/api';
import { BASE_PATH } from '../../../lib/base';
import { count } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import type { StoreRow } from '../../../lib/types';
import { useUnread } from '../../../lib/unread';
import { useLoad } from '../../../lib/use-load';

/** MANUAL C3: the stores this client joined, last visited first. */
export default function Stores() {
  const state = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const unread = useUnread();
  // Decided 2026-12-10 (owner): no store yet → a welcome, not an empty list.
  if (state.data && state.data.stores.length === 0) return <Welcome />;
  return (
    <div className="stack">
      <header className="top">
        <h1 className="row" style={{ gap: 10 }}>
          {/* Decided 2026-12-10 (owner): the Haydar Stores bag logo on client pages. */}
          <img src={`${BASE_PATH}/store-logo.png`} alt="" width={22} height={36} />
          {t('Stores')}
        </h1>
      </header>
      <Loaded
        state={state}
        isEmpty={(d) => d.stores.length === 0}
        empty={t(
          'You have not joined a store yet. Scan the QR poster at a store’s door, or open the link the store sent you.',
        )}
      >
        {({ stores }) => (
          <div className="list" data-testid="store-list">
            {stores.map((s) => (
              <Link
                key={s.id}
                href={`/app/stores/${s.id}`}
                className="list-row"
                data-testid="store-row"
              >
                <Icon name="store" />
                <span className="grow">
                  <strong>{s.name}</strong>
                  {s.address ? <span className="muted small"> · {s.address}</span> : null}
                  {unread.of(s.id) > 0 ? (
                    <span className="pill ok" data-testid="store-unread">
                      {t('{n} new messages', { n: unread.of(s.id) })}
                    </span>
                  ) : null}
                  {s.basketCount > 0 ? (
                    <span className="pill warn">{count(s.basketCount, 'item')}</span>
                  ) : null}
                </span>
                <Icon name="right" />
              </Link>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
