'use client';

import Link from 'next/link';
import { formatDay, formatTime, type Schemas } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useApi } from '../../lib/use-api';
import { Icon } from '../ui';

type IngOrder = Schemas['IngredientOrder'];

/** What counts as "just arrived" on Home. */
const RECENT_MS = 3 * 24 * 60 * 60 * 1000;
const SHOWN = 5;

/**
 * Decided 2026-12-16 (owner): bakery employees see on Home what arrived and can be used now, what
 * was bought and is on its way, and how many are asked for and not bought yet, with a button to
 * order an ingredient. Arrivals come first: they matter most to the people who use them. The
 * full list, with "Arrived and checked", is on Ingredient orders.
 */
export function IngredientsCard() {
  const { data } = useApi<{ items: IngOrder[] }>('/ingredient-orders', 60_000);
  const items = data?.items ?? [];
  const since = Date.now() - RECENT_MS;
  const arrived = items
    .filter((o) => o.status === 'checked' && o.checkedAt && Date.parse(o.checkedAt) >= since)
    .sort((a, b) => Date.parse(b.checkedAt ?? '') - Date.parse(a.checkedAt ?? ''));
  const onTheWay = items.filter((o) => o.status === 'fulfilled');
  const toBuy = items.filter((o) => o.status === 'requested').length;
  const qty = (o: IngOrder) =>
    `${t('{n} packs', { n: o.quantity })} · ${o.ingredient.packQuantity} ${o.ingredient.packUnit}`;

  return (
    <section className="card stack home-ing" data-testid="home-ingredients">
      <div className="row between">
        <h2>{t('Ingredients')}</h2>
        <Link href="/app/ingredient-orders">{t('All ingredient orders')}</Link>
      </div>

      <div className="stack home-ing-group" data-testid="home-ing-arrived">
        <b className="home-ing-title ok">
          <Icon name="check" size={16} />
          {t('Arrived · ready to use')}
        </b>
        {arrived.length ? (
          arrived.slice(0, SHOWN).map((o) => (
            <Link key={o.id} href={`/app/ingredient-orders#io-${o.id}`} className="home-ing-row">
              <span>
                <b>{o.ingredient.name}</b> <span className="muted small">{qty(o)}</span>
              </span>
              <span className="muted small">
                {o.checkedAt ? `${formatDay(o.checkedAt)} ${formatTime(o.checkedAt)}` : ''}
              </span>
            </Link>
          ))
        ) : (
          <span className="muted small">{t('Nothing arrived in the last 3 days.')}</span>
        )}
      </div>

      {onTheWay.length ? (
        <div className="stack home-ing-group" data-testid="home-ing-on-the-way">
          <b className="home-ing-title">{t('Bought · on the way')}</b>
          {onTheWay.slice(0, SHOWN).map((o) => (
            <Link key={o.id} href={`/app/ingredient-orders#io-${o.id}`} className="home-ing-row">
              <span>
                <b>{o.ingredient.name}</b> <span className="muted small">{qty(o)}</span>
              </span>
              <span className="small">{t('Check it in')}</span>
            </Link>
          ))}
        </div>
      ) : null}

      {toBuy ? (
        <Link href="/app/ingredient-orders" className="muted small" data-testid="home-ing-to-buy">
          {t('{n} asked for, not bought yet', { n: toBuy })}
        </Link>
      ) : null}

      <Link href="/app/ingredients" className="btn ghost" data-testid="home-ing-order">
        <Icon name="ingredients" size={18} />
        {t('Order an ingredient')}
      </Link>
    </section>
  );
}
