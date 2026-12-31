'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CancelAll } from '../../../components/cancel-all';
import { Thumb } from '../../../components/cards';
import { ErrorNote, Loaded } from '../../../components/ui';
import { del, get, patch, post } from '../../../lib/api';
import { readStore } from '../../../lib/basket-page';
import { dropWaiting, useWaitingScans } from '../../../lib/basket-sync';
import { count, dayMonth, won } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { scanProblem } from '../../../lib/scan-result';
import { reportUnregistered, unregisteredAnswer } from '../../../lib/unregistered-report';
import { lastStore } from '../../../lib/store-choice';
import type { Basket, Purchase, StorePage } from '../../../lib/types';
import { useAction, useLoad } from '../../../lib/use-load';

type Way = 'transfer' | 'coupon' | 'mixed';

/** 5 → "5", 2.5 → "2.5": a percent without trailing zeros. */
const pct = (n: number) => String(Math.round(n * 100) / 100);

/**
 * MANUAL C2 to C4 (CL-10 to CL-15): the basket, then how to pay. Transfer, coupon, or both
 * (decided 2026-12-09, owner: mixed payment is fine). The coupon covers as much as it can by
 * default; the rest goes by transfer.
 */
function BasketScreen() {
  const router = useRouter();
  const storeId = useSearchParams().get('store') ?? lastStore() ?? '';
  // No store chosen: readStore asks for nothing, and the "pick a store" note below is shown.
  const basket = useLoad(() => readStore<{ basket: Basket }>(storeId, '/basket', get), [storeId]);
  const page = useLoad(() => readStore<StorePage>(storeId, '', get), [storeId]);
  const act = useAction();
  const [changed, setChanged] = useState(false);
  const [way, setWay] = useState<Way | null>(null);
  const [couponPart, setCouponPart] = useState('');
  /** Decided 2026-12-30: the Pay later question is open. */
  const [hurry, setHurry] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // Decided 2026-12-12: scans still waiting for the connection keep Pay closed until each one is
  // added or refused, so the total paid never leaves out an item in the shopper's hands.
  const waiting = useWaitingScans(storeId, (scan, outcome) => {
    if (outcome.kind === 'added') basket.setData({ basket: outcome.basket });
    else if (outcome.kind === 'refused') {
      const code = 'code' in scan.body ? scan.body.code : undefined;
      setRefused(scanProblem(outcome.error, scan.name ? { name: scan.name } : null, code));
      // Decided 2026-12-12 (owner): a code the store does not have goes to its admins by itself.
      if (code && scan.meta && unregisteredAnswer(outcome.error))
        void reportUnregistered(storeId, code, scan.meta, outcome.error);
    }
  });

  const b = basket.data?.basket;
  const balance = page.data?.coupon.balance ?? 0;
  const bank = page.data?.bank ?? null;
  const total = b?.total ?? 0;

  // Smart default: all by coupon when it covers the total, otherwise coupon first and the rest by
  // transfer, otherwise transfer.
  const suggested: Way =
    balance >= total && total > 0 ? 'coupon' : balance > 0 && bank ? 'mixed' : 'transfer';
  const chosen = way ?? suggested;
  useEffect(() => {
    if (chosen === 'mixed' && couponPart === '' && total > 0)
      setCouponPart(String(Math.min(balance, total - 1)));
  }, [chosen, couponPart, balance, total]);

  const couponAmount =
    chosen === 'coupon'
      ? total
      : chosen === 'mixed'
        ? Math.max(0, Math.min(Number(couponPart.replace(/\D/g, '')) || 0, balance, total))
        : 0;
  // Decided 2026-12-18 (owner): the store's transfer discount, off the transfer part only (coupons
  // are discounted already). Same rounding as the API, so the shopper sees what they will send.
  const discountRate = b?.transferDiscount ?? page.data?.transferDiscount ?? 0;
  const discount =
    discountRate > 0
      ? Math.floor(((total - couponAmount) * Math.round(discountRate * 100)) / 10_000)
      : 0;
  const transferAmount = total - couponAmount - discount;
  const problem =
    chosen === 'coupon' && balance < total
      ? t('Your coupon balance here is {balance}. Use coupon and transfer together.', {
          balance: won(balance),
        })
      : transferAmount > 0 && !bank
        ? t('This store does not take transfers yet. Ask staff.')
        : null;

  const setQty = (lineId: string, quantity: number) =>
    act.run(async () => {
      const res =
        quantity < 1
          ? await del<{ basket: Basket }>(`/client/stores/${storeId}/basket/lines/${lineId}`)
          : await patch<{ basket: Basket }>(`/client/stores/${storeId}/basket/lines/${lineId}`, {
              quantity,
            });
      basket.setData(res);
    });

  /** Decided 2026-12-12 (owner): Cancel all empties the basket and goes back to Scan. */
  const cancelAll = () =>
    act.run(async () => {
      dropWaiting(storeId);
      basket.setData(await del<{ basket: Basket }>(`/client/stores/${storeId}/basket/lines`));
      router.push('/app/scan');
    });

  const pay = (later = false) =>
    act.run(async () => {
      setChanged(false);
      const res = await post<
        { pricesChanged: true; basket: Basket } | { pricesChanged: false; purchase: Purchase }
      >(`/client/stores/${storeId}/basket/pay`, {
        couponAmount,
        ...(later ? { payLater: true } : {}),
      });
      if (res.pricesChanged) {
        setHurry(false);
        basket.setData({ basket: res.basket });
        setChanged(true);
        return;
      }
      router.push(`/app/purchases/${res.purchase.id}`);
    });

  if (!storeId) {
    return (
      <div className="empty" data-testid="basket-no-store">
        <Link className="btn" href="/app/stores">
          {t('Join or pick a store first')}
        </Link>
      </div>
    );
  }

  return (
    <div className="stack">
      {waiting.length ? (
        <div className="notice" role="status" data-testid="basket-waiting">
          {t(
            'Waiting for the connection to check {items}: {names}. Pay opens once they are added.',
            {
              items: count(waiting.length, 'item'),
              names: waiting
                .map((w) => w.name ?? ('code' in w.body ? w.body.code : t('Item')))
                .join(', '),
            },
          )}
        </div>
      ) : null}
      {refused ? (
        <div className="notice error" role="status">
          {refused}
        </div>
      ) : null}
      <Loaded
        state={basket}
        isEmpty={(d) => d.basket.lines.length === 0}
        empty={t('Your basket is empty. Scan an item to start.')}
      >
        {({ basket: bk }) => (
          <>
            {changed ? (
              <div className="notice error" data-testid="prices-changed">
                {t('Some prices changed since you scanned. Check the new total, then pay again.')}
              </div>
            ) : null}
            <div className="card" data-testid="basket-lines">
              {bk.lines.map((l) => (
                <div className="line" key={l.id} data-testid="basket-line">
                  <Thumb url={l.imageUrl} />
                  <div>
                    <div>
                      <strong>{l.name}</strong>
                    </div>
                    <div className="muted small">
                      {l.scaleLabel
                        ? `${t('Weighed')} · ${won(l.unitPrice)}`
                        : `${won(l.unitPrice)} × ${l.quantity}`}
                    </div>
                    {/* Decided 2026-12-10 (owner): a weighed pack shows its count and can be
                        taken out with −, never multiplied with +; the next pack is scanned. */}
                    {l.scaleLabel ? (
                      <span className="qty" data-testid="weighed-qty">
                        <button
                          type="button"
                          className="ghost"
                          aria-label={t('One less')}
                          onClick={() => void setQty(l.id, l.quantity - 1)}
                          disabled={act.busy}
                        >
                          −
                        </button>
                        <span data-testid="line-qty">{t('{n} pack', { n: l.quantity })}</span>
                      </span>
                    ) : (
                      <span className="qty">
                        <button
                          type="button"
                          className="ghost"
                          aria-label={t('One less')}
                          onClick={() => void setQty(l.id, l.quantity - 1)}
                          disabled={act.busy}
                        >
                          −
                        </button>
                        <span data-testid="line-qty">{l.quantity}</span>
                        <button
                          type="button"
                          className="ghost"
                          aria-label={t('One more')}
                          onClick={() => void setQty(l.id, l.quantity + 1)}
                          disabled={act.busy || l.quantity >= 999}
                        >
                          +
                        </button>
                      </span>
                    )}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong>{won(l.lineTotal)}</strong>
                    <div>
                      <button
                        type="button"
                        className="link"
                        onClick={() => void setQty(l.id, 0)}
                        disabled={act.busy}
                      >
                        {t('Remove')}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
              <div className="basket-cancel">
                <CancelAll
                  items={bk.itemCount}
                  onConfirm={() => void cancelAll()}
                  busy={act.busy}
                />
              </div>
            </div>
            <section className="card stack">
              <div className="row between">
                <h2 style={{ margin: 0 }}>{t('Total')}</h2>
                <span className="big" data-testid="pay-total">
                  {won(bk.total)}
                </span>
              </div>
              <div className="muted small">
                {t('Coupon balance here: {balance}', { balance: won(balance) })}
              </div>
              <div className="choice" role="radiogroup" aria-label={t('How to pay')}>
                {(
                  [
                    ['transfer', t('Transfer')],
                    ['coupon', t('Coupon')],
                    ['mixed', t('Both')],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={chosen === id}
                    className={chosen === id ? 'on' : ''}
                    onClick={() => setWay(id)}
                    disabled={id !== 'transfer' && balance === 0}
                    data-testid={`way-${id}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {chosen === 'mixed' ? (
                <label>
                  {t('From coupon')}
                  <input
                    inputMode="numeric"
                    value={couponPart}
                    onChange={(e) => setCouponPart(e.target.value)}
                    data-testid="coupon-part"
                  />
                </label>
              ) : null}
              {couponAmount > 0 ? (
                <div className="row between">
                  <span>{t('Coupon')}</span>
                  <strong>{won(couponAmount)}</strong>
                </div>
              ) : null}
              {discount > 0 ? (
                <div className="row between" data-testid="transfer-discount">
                  <span>{t('Transfer discount {rate}%', { rate: pct(discountRate) })}</span>
                  <strong className="discount-minus">−{won(discount)}</strong>
                </div>
              ) : null}
              {transferAmount > 0 ? (
                <div className="row between">
                  <span>{t('Transfer')}</span>
                  <strong>{won(transferAmount)}</strong>
                </div>
              ) : null}
              {discountRate > 0 && chosen !== 'transfer' ? (
                <div className="muted small" data-testid="transfer-discount-hint">
                  {t('Pay by transfer: {rate}% off the part you transfer.', {
                    rate: pct(discountRate),
                  })}
                </div>
              ) : null}
              {problem ? <div className="notice error">{problem}</div> : null}
              <ErrorNote error={act.error} />
              <button
                onClick={() => void pay()}
                disabled={act.busy || problem !== null || waiting.length > 0}
                data-testid="pay"
              >
                {act.busy ? t('Working…') : t('Pay {amount}', { amount: won(bk.total - discount) })}
              </button>
              <p className="muted small">
                {t(
                  'Prices are checked again when you pay. Show the pass at the door when you leave.',
                )}
              </p>
              {page.data?.payLater && transferAmount > 0 && !problem ? (
                <PayLater
                  offer={page.data.payLater}
                  amount={transferAmount}
                  open={hurry}
                  onOpen={setHurry}
                  onTake={() => void pay(true)}
                  disabled={act.busy || waiting.length > 0}
                />
              ) : null}
            </section>
          </>
        )}
      </Loaded>
    </div>
  );
}

/**
 * Decided 2026-12-30 (roadmap, Pay later): under Pay, never beside or instead of it. A quiet link
 * for someone in a hurry; the amount and the day are said before anything is owed. A client who may
 * not use it yet sees nothing here; one who still owes sees the way to pay that first.
 */
function PayLater({
  offer,
  amount,
  open,
  onOpen,
  onTake,
  disabled,
}: {
  offer: NonNullable<StorePage['payLater']>;
  amount: number;
  open: boolean;
  onOpen: (open: boolean) => void;
  onTake: () => void;
  disabled: boolean;
}) {
  if (offer.blocked === 'first') return null;
  if (offer.blocked === 'owing') {
    return (
      <div className="muted small pay-later" data-testid="pay-later-owing">
        {t('You still have a purchase to pay here.')}{' '}
        <Link href={`/app/purchases/${offer.owingId}`}>{t('See it')}</Link>
      </div>
    );
  }
  if (amount > offer.max) {
    return (
      <div className="muted small pay-later" data-testid="pay-later-max">
        {t('Pay later is for up to {amount}.', { amount: won(offer.max) })}
      </div>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        className="link pay-later"
        onClick={() => onOpen(true)}
        disabled={disabled}
        data-testid="pay-later"
      >
        {t('In a hurry? Pay later')}
      </button>
    );
  }
  return (
    <div className="stack pay-later-ask" data-testid="pay-later-ask">
      <strong>
        {t('Take the items now and send {amount} by {day}.', {
          amount: won(amount),
          day: dayMonth(offer.payBy),
        })}
      </strong>
      <span className="muted small">
        {t(
          'You owe the store until then. If you bring the items back, tell the store: only they can close it.',
        )}
      </span>
      <div className="row wrap">
        <button
          type="button"
          className="ghost"
          onClick={onTake}
          disabled={disabled}
          data-testid="pay-later-take"
        >
          {t('Take now, pay by {day}', { day: dayMonth(offer.payBy) })}
        </button>
        <button type="button" className="link" onClick={() => onOpen(false)}>
          {t('Not now')}
        </button>
      </div>
    </div>
  );
}

export default function BasketPage() {
  return (
    <Suspense>
      <BasketScreen />
    </Suspense>
  );
}
