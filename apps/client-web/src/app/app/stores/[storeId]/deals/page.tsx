'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type CSSProperties } from 'react';
import { Icon } from '../../../../../components/icons';
import { Loaded } from '../../../../../components/ui';
import { get } from '../../../../../lib/api';
import { type Deal, dealsOf } from '../../../../../lib/deals';
import { won } from '../../../../../lib/format';
import { storePath } from '../../../../../lib/guest';
import { t } from '../../../../../lib/i18n';
import { useSession } from '../../../../../lib/session';
import { rememberStore } from '../../../../../lib/store-choice';
import type { StorePage } from '../../../../../lib/types';
import { useLoad } from '../../../../../lib/use-load';

/**
 * Owner, 2027-01-01: every product at an app-only price, with how much is off. Opened from the
 * product in the top bar; a guest may look too.
 */
export default function Deals() {
  const { storeId } = useParams<{ storeId: string }>();
  const { guest } = useSession();
  const state = useLoad(
    () => get<StorePage>(storePath(storeId, guest)).then((p) => dealsOf(p.appSales)),
    [storeId, guest],
  );
  return (
    <div className="stack deals-page">
      <section className="deals-hero">
        <span className="deals-hero-tag">{t('SALE')}</span>
        <h1>{t('App-only prices')}</h1>
        <p>{t('You get these prices only when you pay with HayPay.')}</p>
      </section>
      <Loaded
        state={state}
        isEmpty={(d) => !d.length}
        empty={t('No app-only prices right now. Look again soon.')}
      >
        {(deals) => (
          <div className="deals-grid" data-testid="deals">
            {deals.map((d, i) => (
              <DealCard key={d.productId} d={d} i={i} />
            ))}
          </div>
        )}
      </Loaded>
      <Link
        href="/app/scan"
        className="btn"
        onClick={() => rememberStore(storeId)}
        data-testid="deals-scan"
      >
        <Icon name="scan" size={20} />
        {t('Scan to buy')}
      </Link>
    </div>
  );
}

function DealCard({ d, i }: { d: Deal; i: number }) {
  return (
    <article
      className="deal-card"
      // One after another, but the last of a long list does not keep anyone waiting.
      style={{ '--i': Math.min(i, 8) } as CSSProperties}
      data-testid="deal-card"
    >
      <span className="deal-card-pic">
        {d.imageUrl ? (
          <img src={d.imageUrl} alt="" loading="lazy" />
        ) : (
          <span className="ph" aria-hidden="true" />
        )}
        <span className="deal-card-tag">
          {t('SALE')} −{d.percent}%
        </span>
      </span>
      <span className="deal-card-name">{d.name}</span>
      {d.pack ? <span className="muted small">{d.pack}</span> : null}
      <span className="deal-card-price">
        <b>{won(d.price)}</b>
        <span className="was">{won(d.was)}</span>
      </span>
      <span className="deal-card-save">{t('You save {amount}', { amount: won(d.save) })}</span>
    </article>
  );
}
