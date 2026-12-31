'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { post } from '../lib/api';
import { shortDate, won } from '../lib/format';
import { askToSignIn } from '../lib/guest';
import { t } from '../lib/i18n';
import type { StorePage } from '../lib/types';
import { useAction } from '../lib/use-load';

/**
 * Decided 2026-12-30 (docs/decisions/2026-12-30-membership.md): the store's membership, bought with
 * coupon money. The price, the days and "does not renew by itself" are shown before anything is
 * paid, and the saving shown is only what this client would really have saved here.
 */
export function MembershipCard({
  page,
  guest,
  onChanged,
}: {
  page: StorePage;
  guest: boolean;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  const m = page.membership;
  if (!m) return null;
  const short = !guest && page.coupon.balance < m.price;
  const join = async () => {
    const ok = await act.run(() =>
      post(`/client/stores/${page.store.id}/membership`, {
        price: m.price,
        days: m.days,
        discount: m.discount,
      }),
    );
    setAsking(false);
    // Refused means the offer or the balance changed: show the real one.
    onChanged();
    return ok;
  };
  return (
    <section className="card stack" data-testid="membership">
      <div className="row between">
        <strong>{t('Membership')}</strong>
        {m.until ? (
          <span className="pill ok" data-testid="member-until">
            {t('Until {date}', { date: shortDate(m.until) })}
          </span>
        ) : null}
      </div>
      <span className="small">
        {m.until
          ? t('You pay {n}% less than the shelf price. Lower offers still win.', {
              n: m.myDiscount || m.discount,
            })
          : t('{n}% off every shelf price for {days} days.', { n: m.discount, days: m.days })}
      </span>
      {m.wouldHaveSaved > 0 ? (
        <span className="small" data-testid="membership-saved">
          {t('On what you bought here in the last 30 days you would have saved {amount}.', {
            amount: won(m.wouldHaveSaved),
          })}
        </span>
      ) : null}
      {!m.on ? (
        <span className="muted small">{t('The store does not offer it to new members now.')}</span>
      ) : asking ? (
        <>
          <span className="small">
            {t(
              '{price} is taken from your coupon balance. It ends by itself and is never renewed.',
              {
                price: won(m.price),
              },
            )}
          </span>
          {short ? (
            <Link href={`/app/coupons?store=${page.store.id}`} className="btn ghost">
              {t('Your coupon balance is {amount}. Buy a coupon', {
                amount: won(page.coupon.balance),
              })}
            </Link>
          ) : (
            <button onClick={() => void join()} disabled={act.busy} data-testid="membership-pay">
              {t('Pay {amount} from coupons', { amount: won(m.price) })}
            </button>
          )}
          <button className="ghost" onClick={() => setAsking(false)}>
            {t('Not now')}
          </button>
        </>
      ) : (
        <button
          className={`ghost${guest ? ' locked' : ''}`}
          aria-haspopup={guest ? 'dialog' : undefined}
          onClick={() => (guest ? askToSignIn() : setAsking(true))}
          data-testid="membership-join"
        >
          {m.until
            ? t('Add {days} days for {price}', { days: m.days, price: won(m.price) })
            : t('Become a member for {price}', { price: won(m.price) })}
        </button>
      )}
      <ErrorNote error={act.error} />
    </section>
  );
}
