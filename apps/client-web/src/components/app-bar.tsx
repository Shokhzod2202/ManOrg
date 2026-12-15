'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from './icons';
import { get } from '../lib/api';
import { BASE_PATH } from '../lib/base';
import { askToSignIn, storePath } from '../lib/guest';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { BAR_EVENT, lastStore, rememberStore, STORE_EVENT } from '../lib/store-choice';
import type { StorePage, StoreRow } from '../lib/types';
import { useUnread } from '../lib/unread';

/**
 * Decided 2026-12-10 (owner): the client app's top bar on the main tabs. The store's own logo
 * (round) when it uploaded one, else the Haydar Stores logo;
 * the store being shopped (tap to switch when there are several) with a greeting by name, and
 * two icons: messages (unread count) and the basket (items in it). With no store yet it shows
 * the client's name.
 * Decided 2026-12-15 (owner, guest mode): a guest sees the store this phone opened last (from
 * the store's public page); messages and the basket ask to sign in.
 */
export function AppBar({ path }: { path: string }) {
  const { me, guest } = useSession();
  const [stores, setStores] = useState<StoreRow[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const unread = useUnread(path);

  const load = useCallback(() => {
    if (guest) {
      const id = current ?? lastStore();
      if (!id) {
        setStores([]);
        return;
      }
      get<StorePage>(storePath(id, true))
        .then((p) =>
          setStores([
            {
              id: p.store.id,
              name: p.store.name,
              address: p.store.address,
              joinedAt: '',
              lastVisitAt: null,
              logoUrl: null,
              basketCount: 0,
            },
          ]),
        )
        .catch(() => setStores([]));
      return;
    }
    get<{ stores: StoreRow[] }>('/client/stores')
      .then((r) => setStores(r.stores))
      .catch(() => undefined);
  }, [guest, current]);
  useEffect(() => load(), [load, path]);
  useEffect(() => {
    const onStore = (e: Event) => setCurrent((e as CustomEvent<string>).detail);
    window.addEventListener(STORE_EVENT, onStore);
    window.addEventListener(BAR_EVENT, load);
    return () => {
      window.removeEventListener(STORE_EVENT, onStore);
      window.removeEventListener(BAR_EVENT, load);
    };
  }, [load]);

  const list = stores ?? [];
  const chosen = current ?? lastStore();
  const store = list.find((s) => s.id === chosen) ?? list[0] ?? null;
  const firstName = (me?.name ?? '').split(' ')[0] ?? '';
  const chatHref = list.length === 1 && store ? `/app/stores/${store.id}/chat` : '/app/chats';
  const cartCount = store?.basketCount ?? 0;

  return (
    <header className="app-bar" data-testid="app-bar">
      {store?.logoUrl ? (
        <img
          className="app-bar-store-logo"
          src={store.logoUrl}
          alt={store.name}
          width={40}
          height={40}
          data-testid="store-logo"
        />
      ) : (
        <img
          className="app-bar-logo"
          src={`${BASE_PATH}/store-logo.png`}
          alt="Haydar Stores"
          width={26}
          height={42}
        />
      )}
      <div className="app-bar-title">
        <span className="app-bar-hello">
          {firstName ? t('Hello, {name}', { name: firstName }) : 'Haydar Stores'}
        </span>
        {store ? (
          <label className="app-bar-store">
            <span className="app-bar-name" data-testid="app-bar-store">
              {store.name}
            </span>
            {list.length > 1 ? (
              <>
                <Icon name="down" size={16} />
                <select
                  value={store.id}
                  aria-label={t('Store')}
                  data-testid="store-pick"
                  onChange={(e) => {
                    rememberStore(e.target.value);
                    setCurrent(e.target.value);
                  }}
                >
                  {list.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
          </label>
        ) : (
          <span className="app-bar-name">{me?.name ?? (guest ? t('Guest') : '')}</span>
        )}
      </div>
      <Link
        href={chatHref}
        className={`app-bar-btn${guest ? ' locked' : ''}`}
        aria-label={t('Messages')}
        aria-haspopup={guest ? 'dialog' : undefined}
        onClick={guest ? (e) => (e.preventDefault(), askToSignIn()) : undefined}
        data-testid="bar-chat"
      >
        <Icon name="chat" size={22} />
        {unread.total > 0 ? (
          <span className="app-bar-count" data-testid="unread-badge">
            {unread.total}
          </span>
        ) : null}
      </Link>
      <Link
        href={store ? `/app/basket?store=${store.id}` : '/app/basket'}
        className={`app-bar-btn${guest ? ' locked' : ''}`}
        aria-label={t('Basket')}
        aria-haspopup={guest ? 'dialog' : undefined}
        onClick={guest ? (e) => (e.preventDefault(), askToSignIn()) : undefined}
        data-testid="cart"
      >
        <Icon name="cart" size={22} />
        {cartCount > 0 ? (
          <span className="app-bar-count" data-testid="cart-count">
            {cartCount}
          </span>
        ) : null}
      </Link>
    </header>
  );
}
