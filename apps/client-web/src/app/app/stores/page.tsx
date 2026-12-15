'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AuthButtons, GuestWelcome } from '../../../components/guest';
import { Welcome } from '../../../components/welcome';
import { Icon } from '../../../components/icons';
import { StoresMap } from '../../../components/stores-map';
import { Loaded } from '../../../components/ui';
import { get } from '../../../lib/api';
import { count } from '../../../lib/format';
import { storePath } from '../../../lib/guest';
import { t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import { lastStore } from '../../../lib/store-choice';
import type { StorePage, StoreRow } from '../../../lib/types';
import { useUnread } from '../../../lib/unread';
import { useLoad } from '../../../lib/use-load';

/** MANUAL C3: the stores this client joined, last visited first. */
export default function Stores() {
  return useSession().guest ? <GuestStores /> : <MemberStores />;
}

/**
 * Decided 2026-12-15 (owner, guest mode): a guest has no list of joined stores, so the tab shows
 * the store this phone opened last (from its public page). With none, a welcome on how to open
 * one. There is no public list of stores yet.
 */
function GuestStores() {
  const [id] = useState(() => lastStore());
  const state = useLoad(
    () => (id ? get<StorePage>(storePath(id, true)) : Promise.resolve(null)),
    [id],
  );
  if (!id || (state.error && !state.data)) return <GuestWelcome />;
  return (
    <div className="stack stores-on-map">
      <StoresMap stores={state.data ? [state.data.store] : []} />
      <section className="map-panel stack" data-testid="map-panel">
        <h1 className="map-panel-title">{t('Your stores')}</h1>
        <Loaded state={state}>
          {(p) =>
            p ? (
              <div className="list" data-testid="store-list">
                <Link
                  href={`/app/stores/${p.store.id}`}
                  className="list-row"
                  data-testid="store-row"
                >
                  <Icon name="store" />
                  <span className="grow">
                    <strong>{p.store.name}</strong>
                    {p.store.address ? (
                      <span className="muted small"> · {p.store.address}</span>
                    ) : null}
                  </span>
                  <Icon name="right" />
                </Link>
              </div>
            ) : null
          }
        </Loaded>
        <span className="muted small">
          {t('Sign in to see every store you joined, your coupons and your transfers.')}
        </span>
        <div className="row map-panel-auth">
          <AuthButtons next="/app/stores" />
        </div>
      </section>
    </div>
  );
}

function MemberStores() {
  const state = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const unread = useUnread();
  // Decided 2026-12-10 (owner): no store yet → a welcome, not an empty list.
  if (state.data && state.data.stores.length === 0) return <Welcome />;
  // Decided 2026-12-15 (owner): the stores float on a map of where they are.
  return (
    <div className="stack stores-on-map">
      <StoresMap stores={state.data?.stores ?? []} />
      <section className="map-panel stack" data-testid="map-panel">
        <h1 className="map-panel-title">{t('Your stores')}</h1>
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
                  {s.logoUrl ? (
                    <img
                      src={s.logoUrl}
                      alt=""
                      width={36}
                      height={36}
                      className="app-bar-store-logo"
                    />
                  ) : (
                    <Icon name="store" />
                  )}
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
      </section>
    </div>
  );
}
