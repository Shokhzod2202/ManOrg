'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from './icons';
import { ProductCard } from './product-card';
import { Scanner } from './scanner';
import { ErrorNote, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { seoulDate, won } from '../lib/format';
import { dayLabel, type Supplier } from '../lib/suppliers';
import { useAction, useDebounced, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

interface Item {
  id: string;
  name: string;
  productCode: string | null;
  packQuantity: number | null;
  packUnit: string | null;
  halalStatus: string;
  available: boolean;
  anchorPrice: number | null;
  regularPrice: number | null;
  yourPrice: number | null;
  expiryDate: string | null;
  halalCertUntil: string | null;
  imageUrl: string | null;
  sale: { salePrice: number; until: string | null } | null;
  starred: boolean;
}

/**
 * Decided 2026-12-08 (owner): ordering is the supplier's catalog and nothing else. Search (or scan)
 * at the top, starred products first, a quantity on each card, and a bar with the total. The
 * delivery day starts on the next open one and is changed in the review sheet, where the order is
 * placed. The server checks the day, the cut-off and the minimum again.
 */
export function OrderForm({
  supplier,
  onPlaced,
}: {
  supplier: Supplier;
  /** Called after the order is placed; without it the page goes to the orders list. */
  onPlaced?: () => void;
}) {
  const router = useRouter();
  const supplierId = supplier.organization.id;
  const distributor = supplier.organization.type === 'distributor';
  const openDays = supplier.nextDeliveryDays.filter((d) => d.open);
  const [date, setDate] = useState(distributor ? (openDays[0]?.date ?? '') : seoulDate(1));
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [onlyStarred, setOnlyStarred] = useState(false);
  const catalog = useLoad(
    () =>
      get<{ items: Item[] }>(
        `/market/suppliers/${supplierId}/catalog?q=${encodeURIComponent(query)}`,
      ),
    [supplierId, query],
  );
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const starred = (i: Item) => stars[i.id] ?? i.starred;
  const [qty, setQty] = useState<Record<string, number>>({});
  const [names, setNames] = useState<Record<string, Item>>({});
  const [reviewing, setReviewing] = useState(false);
  const act = useAction();

  useEffect(() => {
    if (!reviewing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setReviewing(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reviewing]);

  const lines = Object.entries(qty).filter(([, n]) => n > 0);
  const total = useMemo(
    () => lines.reduce((s, [id, n]) => s + (names[id]?.yourPrice ?? 0) * n, 0),
    [lines, names],
  );
  const min = supplier.terms.minOrderValue ?? null;
  const short = min !== null && total < min;

  const setLine = (i: Item, n: number) => {
    setNames({ ...names, [i.id]: i });
    setQty({ ...qty, [i.id]: Math.max(0, Math.floor(n)) });
  };

  async function toggleStar(i: Item) {
    const next = !starred(i);
    setStars({ ...stars, [i.id]: next });
    try {
      await put(`/market/suppliers/${supplierId}/catalog/${i.id}/star`, { starred: next });
    } catch {
      setStars((s) => ({ ...s, [i.id]: !next }));
    }
  }

  async function place() {
    const ok = await act.run(() =>
      post('/orders', {
        providerId: supplierId,
        deliveryDate: date,
        lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (!ok) return;
    setReviewing(false);
    if (onPlaced) {
      setQty({});
      onPlaced();
    } else router.push('/app/orders');
  }

  const noDays = distributor && !openDays.length;

  return (
    <div className="stack order-form">
      <div className="order-search">
        <span className="order-search-box">
          <Icon name="search" size={18} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search name, code or barcode')}
            aria-label={t('Search the catalog')}
            enterKeyHint="search"
          />
        </span>
        <Scanner compact onCode={(c) => setQ(c)} />
      </div>
      <Loaded
        state={catalog}
        isEmpty={(d) => !d.items.length}
        empty={q ? t('No products match.') : t('This supplier has no products yet.')}
      >
        {(d) => {
          const count = d.items.filter(starred).length;
          const shown = [...d.items]
            .filter((i) => !onlyStarred || starred(i))
            .sort((a, b) => Number(starred(b)) - Number(starred(a)));
          return (
            <>
              {count ? (
                <div className="chips" role="group" aria-label={t('Show')}>
                  <button
                    type="button"
                    className={`chip-btn${onlyStarred ? '' : ' on'}`}
                    aria-pressed={!onlyStarred}
                    onClick={() => setOnlyStarred(false)}
                  >
                    {t('All')}
                  </button>
                  <button
                    type="button"
                    className={`chip-btn${onlyStarred ? ' on' : ''}`}
                    aria-pressed={onlyStarred}
                    onClick={() => setOnlyStarred(true)}
                  >
                    <Icon name="star" size={16} filled /> {t('Starred ({n})', { n: count })}
                  </button>
                </div>
              ) : null}
              <div className="catalog-grid">
                {shown.map((i) => (
                  <ProductCard
                    key={i.id}
                    p={i}
                    price={i.yourPrice}
                    was={i.sale ? i.regularPrice : i.anchorPrice}
                    testId={`item-${i.name}`}
                  >
                    <button
                      type="button"
                      className={`star-btn${starred(i) ? ' on' : ''}`}
                      aria-pressed={starred(i)}
                      aria-label={
                        starred(i)
                          ? t('Unstar {name}', { name: i.name })
                          : t('Star {name}', { name: i.name })
                      }
                      onClick={() => void toggleStar(i)}
                    >
                      <Icon name="star" size={20} filled={starred(i)} />
                    </button>
                    {i.available ? (
                      <span className="stepper">
                        <button
                          type="button"
                          className="ghost"
                          aria-label={`Fewer ${i.name}`}
                          onClick={() => setLine(i, (qty[i.id] ?? 0) - 1)}
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min={0}
                          inputMode="numeric"
                          aria-label={t('Quantity of {name}', { name: i.name })}
                          value={qty[i.id] ?? ''}
                          onChange={(e) => setLine(i, Number(e.target.value) || 0)}
                        />
                        <button
                          type="button"
                          aria-label={`More ${i.name}`}
                          onClick={() => setLine(i, (qty[i.id] ?? 0) + 1)}
                        >
                          +
                        </button>
                      </span>
                    ) : null}
                  </ProductCard>
                ))}
              </div>
            </>
          );
        }}
      </Loaded>

      <div className="order-bar">
        <div style={{ minWidth: 0 }}>
          <b>
            {lines.length
              ? t('{n} lines · {total}', { n: lines.length, total: won(total) })
              : t('Nothing added yet')}
          </b>
          <div className="small">
            {noDays
              ? t('No delivery day open')
              : t('Delivery {day}', { day: date ? dayLabel(date) : '—' })}
          </div>
        </div>
        <button disabled={!lines.length} onClick={() => setReviewing(true)}>
          {t('Review')}
        </button>
      </div>

      {reviewing ? (
        <div className="sheet-wrap" onClick={() => setReviewing(false)}>
          <div
            className="sheet stack"
            role="dialog"
            aria-modal="true"
            aria-label={t('Review order')}
            onClick={(e) => e.stopPropagation()}
            data-testid="review"
          >
            <span className="grab" aria-hidden />
            <div className="row between">
              <b style={{ fontSize: '1.2rem' }}>{t('Review order')}</b>
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Close')}
                onClick={() => setReviewing(false)}
              >
                ✕
              </button>
            </div>
            <label>
              {t('Delivery day')}
              {distributor ? (
                openDays.length ? (
                  <select value={date} onChange={(e) => setDate(e.target.value)}>
                    {openDays.slice(0, 10).map((d) => (
                      <option key={d.date} value={d.date}>
                        {t('{day} · order by {date} {time}', {
                          day: dayLabel(d.date),
                          date: dayLabel(d.orderBy.date),
                          time: d.orderBy.time,
                        })}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="notice error">
                    {t('This supplier has no delivery days for you yet.')}
                  </span>
                )
              ) : (
                <input
                  type="date"
                  value={date}
                  min={seoulDate()}
                  onChange={(e) => setDate(e.target.value)}
                />
              )}
            </label>
            <div className="list" style={{ padding: 0 }}>
              {lines.map(([id, n]) => (
                <div key={id} className="list-row">
                  <span className="grow">
                    <b>{names[id]?.name}</b>
                    <span className="muted small">
                      {n} × {won(names[id]?.yourPrice)}
                    </span>
                  </span>
                  <b>{won((names[id]?.yourPrice ?? 0) * n)}</b>
                </div>
              ))}
            </div>
            <div className="row between">
              <b>{t('Total')}</b>
              <b>{won(total)}</b>
            </div>
            {min !== null ? (
              <div className={`notice ${short ? 'error' : 'ok'}`}>
                {short
                  ? t('The smallest order is {min}. Add {min2} more.', {
                      min: won(min),
                      min2: won(min - total),
                    })
                  : t('Over the {min} minimum.', { min: won(min) })}
              </div>
            ) : null}
            <ErrorNote error={act.error} />
            <button disabled={act.busy || short || !date} onClick={() => void place()}>
              {act.busy ? t('Placing…') : t('Place order')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
