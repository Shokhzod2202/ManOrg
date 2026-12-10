'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CopyButton } from '../../../components/copy';
import {
  type ProofFile,
  proofForm,
  SenderName,
  TransferProof,
} from '../../../components/transfer-proof';
import { useSession } from '../../../lib/session';
import { ErrorNote, Loaded } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { won } from '../../../lib/format';
import { intl, t } from '../../../lib/i18n';
import { mark } from '../../../lib/mark';
import { lastStore } from '../../../lib/store-choice';
import type { Coupons, StorePage, StoreRow } from '../../../lib/types';
import { useAction, useLoad } from '../../../lib/use-load';

const KIND: Record<string, string> = {
  top_up: mark('Bought'),
  spend: mark('Spent'),
  refund: mark('Given back'),
  adjust: mark('Changed by the store'),
};
const ORDER: Record<string, string> = {
  pending_payment: mark('Waiting for transfer'),
  approved: mark('Added'),
  rejected: mark('Not received'),
  cancelled: mark('Cancelled'),
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(intl(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Seoul',
  });

/**
 * MANUAL C6 (CL-16, CL-17): coupon balances, buying more, and every change. Decided 2026-12-09
 * (owner): a balance works in the stores of the same owner (a coupon group), is spent in parts,
 * never runs out and is never paid back in cash.
 */
function CouponsScreen() {
  const state = useLoad(() => get<Coupons>('/client/coupons'));
  const stores = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const asked = useSearchParams().get('store');
  const [storeId, setStoreId] = useState<string | null>(null);
  const list = stores.data?.stores ?? [];
  const shopId =
    storeId ??
    list.find((s) => s.id === asked)?.id ??
    list.find((s) => s.id === lastStore())?.id ??
    list[0]?.id ??
    null;

  return (
    <div className="stack">
      <header className="top">
        <h1>{t('Coupons')}</h1>
      </header>
      <Loaded
        state={state}
        isEmpty={(d) => d.balances.length === 0 && d.orders.length === 0}
        empty={t('No coupons yet. Buy one below and spend it in parts.')}
      >
        {(d) => (
          <>
            {d.balances.map((b) => (
              <div className="card" key={b.couponGroupId ?? b.stores[0]?.id} data-testid="balance">
                <div className="row between">
                  <strong>{b.groupName ?? b.stores[0]?.name}</strong>
                  <span className="big" data-testid="balance-amount">
                    {won(b.balance)}
                  </span>
                </div>
                <div className="muted small">
                  {t('Works in: {stores}', { stores: b.stores.map((s) => s.name).join(', ') })}
                </div>
              </div>
            ))}
            {d.orders
              .filter((o) => o.status === 'pending_payment')
              .map((o) => (
                <PendingOrder key={o.id} order={o} onChange={() => void state.reload()} />
              ))}
          </>
        )}
      </Loaded>
      {list.length ? (
        <section className="stack">
          <h2>{t('Buy coupons')}</h2>
          {list.length > 1 ? (
            <select
              value={shopId ?? ''}
              onChange={(e) => setStoreId(e.target.value)}
              aria-label={t('Store')}
            >
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : null}
          {shopId ? (
            <Offers key={shopId} storeId={shopId} onOrdered={() => void state.reload()} />
          ) : null}
        </section>
      ) : null}
      {state.data && state.data.history.length ? (
        <section className="stack">
          <h2>{t('History')}</h2>
          <div className="list" data-testid="coupon-history">
            {state.data.history.map((h) => (
              <div className="list-row" key={h.id}>
                <span className="grow">
                  <strong>{t(KIND[h.kind] ?? h.kind)}</strong>
                  <span className="muted small">
                    {' '}
                    · {h.store.name} · {day(h.at)}
                    {h.reason ? ` · ${h.reason}` : ''}
                  </span>
                </span>
                <strong>
                  {h.amount > 0 ? '+' : ''}
                  {won(h.amount)}
                </strong>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {state.data && state.data.orders.some((o) => o.status !== 'pending_payment') ? (
        <section className="stack">
          <h2>{t('Coupon orders')}</h2>
          <div className="list">
            {state.data.orders
              .filter((o) => o.status !== 'pending_payment')
              .map((o) => (
                <div className="list-row" key={o.id}>
                  <span className="grow">
                    <strong>{won(o.value)}</strong>
                    <span className="muted small">
                      {' '}
                      · {o.store.name} · {day(o.createdAt)}
                      {o.rejectReason ? ` · ${o.rejectReason}` : ''}
                    </span>
                  </span>
                  <span className="pill grey">{t(ORDER[o.status] ?? o.status)}</span>
                </div>
              ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Offers({ storeId, onOrdered }: { storeId: string; onOrdered: () => void }) {
  const page = useLoad(() => get<StorePage>(`/client/stores/${storeId}`), [storeId]);
  const act = useAction();
  const order = (offerId: string) =>
    act.run(async () => {
      await post(`/client/stores/${storeId}/coupon-orders`, { offerId });
      onOrdered();
    });
  return (
    <Loaded
      state={page}
      isEmpty={(p) => p.couponOffers.length === 0 || !p.bank}
      empty={t('This store does not sell coupons in the app yet.')}
    >
      {(p) => (
        <div className="stack">
          {p.couponOffers.map((o) => (
            <div className="card row between" key={o.id} data-testid="coupon-offer">
              <span>
                <strong>{t('Get {value}', { value: won(o.value) })}</strong>
                <span className="muted small">
                  {' '}
                  {t('for {price}', { price: won(o.price) })}
                  {o.value > o.price
                    ? ` · ${t('{amount} extra', { amount: won(o.value - o.price) })}`
                    : ''}
                </span>
              </span>
              <button onClick={() => void order(o.id)} disabled={act.busy} data-testid="buy-coupon">
                {t('Buy')}
              </button>
            </div>
          ))}
          <ErrorNote error={act.error} />
        </div>
      )}
    </Loaded>
  );
}

function PendingOrder({
  order: o,
  onChange,
}: {
  order: Coupons['orders'][number];
  onChange: () => void;
}) {
  const page = useLoad(() => get<StorePage>(`/client/stores/${o.store.id}`), [o.store.id]);
  const act = useAction();
  const bank = page.data?.bank;
  const [proof, setProof] = useState<ProofFile | null>(null);
  const { me, reloadMe } = useSession();
  const remembered = me?.bankHolderName ?? '';
  const [sender, setSender] = useState(remembered);
  useEffect(() => {
    if (remembered && !sender) setSender(remembered);
  }, [remembered, sender]);
  // Decided 2026-12-10 (owner): sent only with the screenshot or receipt of the transfer.
  const sent = () =>
    act.run(async () => {
      if (!proof || !sender.trim()) return;
      await post(`/client/coupon-orders/${o.id}/sent`, proofForm(proof, sender));
      void reloadMe();
      onChange();
    });
  const cancel = () =>
    act.run(async () => {
      await post(`/client/coupon-orders/${o.id}/cancel`);
      onChange();
    });
  if (o.sentAt)
    return (
      <div className="card status-card" data-testid="coupon-waiting">
        <span className="spinner" aria-hidden="true" />
        <strong>
          {t('Waiting for {store} to see your transfer of {amount}', {
            store: o.store.name,
            amount: won(o.price),
          })}
        </strong>
        <button className="ghost" onClick={onChange}>
          {t('Check again')}
        </button>
      </div>
    );
  return (
    <section className="card stack" data-testid="coupon-pending">
      <h2>
        {t('Send {amount} for a {value} coupon', { amount: won(o.price), value: won(o.value) })}
      </h2>
      {bank ? (
        <>
          <div className="copy-row">
            <span>
              {bank.bankName} {bank.accountNumber}
              <span className="muted small" style={{ display: 'block', fontWeight: 500 }}>
                {bank.accountHolder}
              </span>
            </span>
            <CopyButton
              text={`${bank.bankName ?? ''} ${bank.accountNumber ?? ''}`.trim()}
              label={t('Copy')}
            />
          </div>
          <div className="copy-row">
            <span>{won(o.price)}</span>
            <CopyButton text={String(o.price)} label={t('Copy')} />
          </div>
        </>
      ) : page.loading ? (
        <div className="empty">{t('Loading…')}</div>
      ) : (
        <div className="notice error">
          {t('This store does not take transfers yet. Ask staff.')}
        </div>
      )}
      {bank ? (
        <SenderName
          value={sender}
          onChange={setSender}
          remembered={remembered}
          disabled={act.busy}
        />
      ) : null}
      {bank ? (
        <TransferProof
          value={proof}
          onChange={setProof}
          disabled={act.busy}
          hint={t('The store checks it before your coupon is added. Required.')}
        />
      ) : null}
      <ErrorNote error={act.error} />
      <button
        onClick={() => void sent()}
        disabled={act.busy || !bank || !proof || !sender.trim()}
        data-testid="coupon-sent"
      >
        {t('I have sent it')}
      </button>
      <button className="ghost" onClick={() => void cancel()} disabled={act.busy}>
        {t('Cancel')}
      </button>
    </section>
  );
}

export default function CouponsPage() {
  return (
    <Suspense>
      <CouponsScreen />
    </Suspense>
  );
}
