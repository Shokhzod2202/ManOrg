'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DealRotor } from './deal-rotor';
import { Icon } from './icons';
import { get } from '../lib/api';
import { useBarDeals } from '../lib/bar-deals';
import { BASE_PATH, logoSrc } from '../lib/base';
import { askToSignIn, storePath } from '../lib/guest';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { BAR_EVENT, lastStore, rememberStore, STORE_EVENT } from '../lib/store-choice';
import {
  insideStore,
  purchaseId,
  storeAskId,
  storeChatId,
  storeDealsId,
  storePageId,
  storePickupId,
} from '../lib/tabs';
import type { StorePage, StoreRow } from '../lib/types';
import { useUnread } from '../lib/unread';

/**
 * Decided 2026-12-10 (owner): the client app's top bar. Inside a store the circle is that
 * store's logo, or the HayPay mark when it has none. Home, the stores list and the other tabs
 * show the HayPay lockup. The store being shopped (tap to switch when there are several) with a
 * greeting by name, and two icons: messages (unread count) and the basket (items in it). With no
 * store yet it shows the client's name.
 * Decided 2026-12-15 (owner, guest mode): a guest sees the store this phone opened last (from
 * the store's public page); messages and the basket ask to sign in.
 */
export function AppBar({ path, backHref: up }: { path: string; backHref?: string | null }) {
  const { me, guest } = useSession();
  const search = useSearchParams();
  // The AI manager and the app-only prices opened from Scan go back to Scan, where the basket is.
  const fromScan = search.get('from') === 'scan' && (storeAskId(path) || storeDealsId(path));
  const backHref = fromScan ? '/app/scan' : up;
  const [stores, setStores] = useState<StoreRow[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const unread = useUnread(path);
  const receipt = purchaseId(path);
  const [purchaseStore, setPurchaseStore] = useState<string | null>(null);
  // A receipt names its store in the purchase, not in the address.
  useEffect(() => {
    if (!receipt || guest) {
      setPurchaseStore(null);
      return;
    }
    let gone = false;
    get<{ purchase: { store: { id: string } } }>(`/client/purchases/${receipt}`)
      .then((r) => {
        if (!gone) setPurchaseStore(r.purchase.store.id);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [receipt, guest]);
  // The chat, the store page, the basket and a receipt are about one store.
  const pinned =
    storeChatId(path) ??
    storePageId(path) ??
    storePickupId(path) ??
    storeAskId(path) ??
    storeDealsId(path) ??
    (path === '/app/basket' ? search.get('store') : null) ??
    purchaseStore;
  const waitingForStore = Boolean(receipt) && !purchaseStore;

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
  const chosen = pinned || (waitingForStore ? null : current || lastStore());
  const store =
    (chosen ? list.find((s) => s.id === chosen) : null) ??
    (pinned || waitingForStore ? null : (list[0] ?? null));
  // Inside a store the circle is that store's logo, or the HayPay mark when it has none.
  // Home, the stores list and the other tabs keep the lockup.
  const inThisStore = insideStore(path) && Boolean(store);
  const firstName = (me?.name ?? '').split(' ')[0] ?? '';
  const chatHref =
    (pinned || list.length === 1) && store ? `/app/stores/${store.id}/chat` : '/app/chats';
  const cartCount = store?.basketCount ?? 0;
  const messagesOn = Boolean(storeChatId(path));
  const basketOn = path === '/app/basket';
  const deals = useBarDeals(store?.id);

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
      {inThisStore && store?.logoUrl ? (
        <img
          className="app-bar-store-logo"
          src={logoSrc(store.logoUrl)}
          alt={store.name}
          width={40}
          height={40}
          data-testid="store-logo"
        />
      ) : inThisStore ? (
        <img
          className="app-bar-store-logo"
          src={`${BASE_PATH}/haypay-icon.svg`}
          alt={t('HayPay')}
          width={40}
          height={40}
          data-testid="store-logo-fallback"
        />
      ) : (
        <img
          className="app-bar-logo haypay-lockup"
          src={`${BASE_PATH}/haypay-lockup.svg`}
          alt={t('HayPay')}
          data-testid="bar-lockup"
        />
      )}
      <DealRotor
        deals={deals}
        href={`/app/stores/${store?.id}/deals${path === '/app/scan' ? '?from=scan' : ''}`}
      >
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
          <span className="app-bar-name">{me?.name ?? (guest ? t('Guest') : '')}</span>
        )}
      </DealRotor>
      <Link
        href={chatHref}
        className={`app-bar-btn${messagesOn ? ' on' : ''}${guest ? ' locked' : ''}`}
        aria-label={t('Messages')}
        aria-current={messagesOn ? 'page' : undefined}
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
        className={`app-bar-btn${basketOn ? ' on' : ''}${guest ? ' locked' : ''}`}
        aria-label={t('Basket')}
        aria-current={basketOn ? 'page' : undefined}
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
