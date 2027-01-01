'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ProductTile } from '../../../../components/cards';
import { Directions } from '../../../../components/directions';
import { Icon } from '../../../../components/icons';
import { MembershipCard } from '../../../../components/membership';
import { Loaded } from '../../../../components/ui';
import { get } from '../../../../lib/api';
import { useShowDeals } from '../../../../lib/bar-deals';
import { won } from '../../../../lib/format';
import { askToSignIn, storePath } from '../../../../lib/guest';
import { intl, t } from '../../../../lib/i18n';
import { useSession } from '../../../../lib/session';
import { rememberStore } from '../../../../lib/store-choice';
import type { StorePage } from '../../../../lib/types';
import { useUnread } from '../../../../lib/unread';
import { useLoad } from '../../../../lib/use-load';

/**
 * MANUAL C3: one store, with its app-only prices, new products and coupon balance (value first).
 * Decided 2026-12-15 (owner, guest mode): a guest sees the store's public page (prices, menu, new
 * products); messages and coupons ask to sign in, and there is no balance or points.
 */
export default function Store() {
  const { storeId } = useParams<{ storeId: string }>();
  const router = useRouter();
  const { guest } = useSession();
  const state = useLoad(() => get<StorePage>(storePath(storeId, guest)), [storeId, guest]);
  const unread = useUnread();
  useShowDeals(state.data);
  const shop = () => {
    rememberStore(storeId);
    router.push('/app/scan');
  };
  return (
    <Loaded state={state}>
      {(p) => (
        <div className="stack">
          {p.store.address ? <p className="muted small">{p.store.address}</p> : null}
          <div className="row" style={{ gap: 8 }}>
            <button onClick={shop} data-testid="shop-here" style={{ flex: 1 }}>
              {t('Shop here')}
            </button>
            <Link
              href={`/app/stores/${storeId}/chat`}
              className={`btn ghost${guest ? ' locked' : ''}`}
              aria-haspopup={guest ? 'dialog' : undefined}
              onClick={guest ? (e) => (e.preventDefault(), askToSignIn()) : undefined}
              data-testid="store-chat"
            >
              <Icon name="chat" size={20} />
              {t('Message')}
              {unread.of(storeId) > 0 ? (
                <span className="badge-count">{unread.of(storeId)}</span>
              ) : null}
            </Link>
          </div>
          {p.pickup && p.menu.length + p.newProducts.length + p.appSales.length > 0 ? (
            <Link
              href={`/app/stores/${storeId}/pickup`}
              className={`btn ghost${guest ? ' locked' : ''}`}
              aria-haspopup={guest ? 'dialog' : undefined}
              onClick={guest ? (e) => (e.preventDefault(), askToSignIn()) : undefined}
              data-testid="order-pickup"
            >
              {t('Order for pickup')}
            </Link>
          ) : null}
          {p.ask ? (
            <Link
              href={`/app/stores/${storeId}/ask`}
              className={`btn ghost${guest ? ' locked' : ''}`}
              aria-haspopup={guest ? 'dialog' : undefined}
              onClick={guest ? (e) => (e.preventDefault(), askToSignIn()) : undefined}
              data-testid="ask-store"
            >
              {t('Ask what the store has')}
            </Link>
          ) : null}
          {typeof p.store.latitude === 'number' && typeof p.store.longitude === 'number' ? (
            <Directions
              place={{
                name: p.store.name,
                latitude: p.store.latitude,
                longitude: p.store.longitude,
                address: p.store.address,
              }}
            />
          ) : null}
          {guest ? null : (
            <div className="card row between">
              <span>{t('Coupon balance')}</span>
              <strong data-testid="store-coupon-balance">{won(p.coupon.balance)}</strong>
            </div>
          )}
          <MembershipCard page={p} guest={guest} onChanged={() => void state.reload()} />
          {!guest && p.points && (p.points.enabled || p.points.balance !== 0) ? (
            <section className="card stack" data-testid="store-points">
              <div className="row between">
                <span>{t('Your points')}</span>
                <strong data-testid="store-points-balance">
                  {p.points.balance.toLocaleString(intl())}
                </strong>
              </div>
              {p.points.enabled ? (
                <span className="muted small">
                  {t('You get {rate}% back as points when you pay by transfer here.', {
                    rate: p.points.rate,
                  })}{' '}
                  {t('Ask at the counter to use them.')}
                </span>
              ) : (
                <span className="muted small">
                  {t(
                    'This store does not give new points right now. Ask at the counter to use yours.',
                  )}
                </span>
              )}
              {p.points.history.length ? (
                <details>
                  <summary className="small">{t('Points history')}</summary>
                  <div className="stack" style={{ gap: 4, marginTop: 8 }}>
                    {p.points.history.map((h) => (
                      <div key={h.id} className="row between small">
                        <span className="muted">
                          {new Date(h.createdAt).toLocaleDateString(intl(), {
                            day: 'numeric',
                            month: 'short',
                            timeZone: 'Asia/Seoul',
                          })}{' '}
                          ·{' '}
                          {h.kind === 'earn'
                            ? t('Purchase')
                            : h.kind === 'reverse'
                              ? t('Refund')
                              : (h.reason ?? '')}
                        </span>
                        <b>{h.amount > 0 ? `+${h.amount}` : h.amount}</b>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </section>
          ) : null}
          {p.appSales.length ? (
            <section className="stack">
              <h2>{t('App-only prices')}</h2>
              <div className="menu-grid">
                {p.appSales.map((c) => (
                  <ProductTile key={c.productId} card={c} />
                ))}
              </div>
            </section>
          ) : null}
          {p.newProducts.length ? (
            <section className="stack">
              <h2>{t('New in store')}</h2>
              <div className="menu-grid">
                {p.newProducts.map((c) => (
                  <ProductTile key={c.productId} card={c} />
                ))}
              </div>
            </section>
          ) : null}
          {p.couponOffers.length ? (
            <section className="stack">
              <h2>{t('Coupons')}</h2>
              <Link
                href={`/app/coupons?store=${p.store.id}`}
                className={`card row between${guest ? ' locked' : ''}`}
                aria-haspopup={guest ? 'dialog' : undefined}
                onClick={guest ? (e) => (e.preventDefault(), askToSignIn()) : undefined}
              >
                <span>
                  {t('Pay {price}, get {value} to spend', {
                    price: won(p.couponOffers[0]!.price),
                    value: won(p.couponOffers[0]!.value),
                  })}
                </span>
                <Icon name="right" />
              </Link>
            </section>
          ) : null}
          {!p.appSales.length && !p.newProducts.length ? (
            <p className="muted small">
              {t('Scan the barcode of anything you pick up; the price is shown before you pay.')}
            </p>
          ) : null}
        </div>
      )}
    </Loaded>
  );
}
