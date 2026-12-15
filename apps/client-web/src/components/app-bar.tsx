'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from './icons';
import { get } from '../lib/api';
import { BASE_PATH } from '../lib/base';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { BAR_EVENT, lastStore, rememberStore, STORE_EVENT } from '../lib/store-choice';
import { storeChatId } from '../lib/tabs';
import type { StoreRow } from '../lib/types';
import { useUnread } from '../lib/unread';

/**
 * Decided 2026-12-10 (owner): the client app's top bar on the main tabs. The store's own logo
 * (round) when it uploaded one, else the HayPay lockup;
 * the store being shopped (tap to switch when there are several) with a greeting by name, and
 * two icons: messages (unread count) and the basket (items in it). With no store yet it shows
 * the client's name.
 */
export function AppBar({ path, backHref }: { path: string; backHref?: string | null }) {
  const { me } = useSession();
  const search = useSearchParams();
  const [stores, setStores] = useState<StoreRow[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const unread = useUnread(path);
  // The chat and the basket are about one store. The bar shows that store, not whichever was last.
  const pinned = storeChatId(path) ?? (path === '/app/basket' ? search.get('store') : null);

  const load = useCallback(() => {
    get<{ stores: StoreRow[] }>('/client/stores')
      .then((r) => setStores(r.stores))
      .catch(() => undefined);
  }, []);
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
  const chosen = pinned || current || lastStore();
  const store = list.find((s) => s.id === chosen) ?? (pinned ? null : (list[0] ?? null));
  const firstName = (me?.name ?? '').split(' ')[0] ?? '';
  const chatHref =
    (pinned || list.length === 1) && store ? `/app/stores/${store.id}/chat` : '/app/chats';
  const cartCount = store?.basketCount ?? 0;
  const messagesOn = Boolean(storeChatId(path));
  const basketOn = path === '/app/basket';

  return (
    <header className="app-bar" data-testid="app-bar">
      {backHref ? (
        <Link
          href={backHref}
          className="app-bar-back"
          aria-label={t('Back')}
          data-testid="bar-back"
        >
          <Icon name="back" size={22} />
        </Link>
      ) : null}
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
          className="app-bar-logo haypay-lockup"
          src={`${BASE_PATH}/haypay-lockup.svg`}
          alt={t('HayPay')}
        />
      )}
      <div className="app-bar-title">
        <span className="app-bar-hello">
          {firstName ? t('Hello, {name}', { name: firstName }) : t('HayPay')}
        </span>
        {store ? (
          <label className="app-bar-store">
            <span className="app-bar-name" data-testid="app-bar-store">
              {store.name}
            </span>
            {list.length > 1 && !pinned ? (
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
          <span className="app-bar-name">{me?.name ?? ''}</span>
        )}
      </div>
      <Link
        href={chatHref}
        className={`app-bar-btn${messagesOn ? ' on' : ''}`}
        aria-label={t('Messages')}
        aria-current={messagesOn ? 'page' : undefined}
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
        className={`app-bar-btn${basketOn ? ' on' : ''}`}
        aria-label={t('Basket')}
        aria-current={basketOn ? 'page' : undefined}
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
