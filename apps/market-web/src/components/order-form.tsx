'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Icon } from './icons';
import { Scanner } from './scanner';
import { type Terms, termsText } from './terms';
import { ErrorNote, HalalPill, Loaded, PageHead } from './ui';
import { get, post } from '../lib/api';
import { seoulDate, won } from '../lib/format';
import { useAction, useDebounced, useLoad } from '../lib/use-load';
import { intl, t } from '../lib/i18n';

interface DeliveryDay {
  date: string;
  orderBy: { date: string; time: string };
  open: boolean;
}
interface Supplier {
  status: string;
  organization: { id: string; name: string; type: string; typeLabel: string };
  tier: { name: string; discountPercent: number } | null;
  terms: Terms;
  nextDeliveryDays: DeliveryDay[];
}
interface Item {
  id: string;
  name: string;
  productCode: string | null;
  packQuantity: number | null;
  packUnit: string | null;
  halalStatus: string;
  available: boolean;
  anchorPrice: number | null;
  yourPrice: number | null;
}

const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(intl(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/**
 * Ordering from a supplier, phone first (decided 2026-12-06, store plan): pick the supplier, a
 * delivery day with its cut-off, add items at your own price (search, scan or type), review and
 * place. The server checks the day, the cut-off and the minimum again.
 */
export function OrderForm({
  supplierId: fixed,
  onPlaced,
}: {
  /** Decided 2026-12-07: on a distributor's page the form orders from that one supplier. */
  supplierId?: string;
  /** Called after the order is placed; without it the page goes to the orders list. */
  onPlaced?: () => void;
} = {}) {
  const params = useSearchParams();
  const router = useRouter();
  const suppliers = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const approved = (suppliers.data?.items ?? []).filter((s) => s.status === 'approved');
  const [chosen, setChosen] = useState(fixed ?? params.get('supplier') ?? '');
  const supplier = approved.find((s) => s.organization.id === chosen) ?? approved[0] ?? null;
  const supplierId = supplier?.organization.id ?? '';
  const distributor = supplier?.organization.type === 'distributor';
  const firstOpen = supplier?.nextDeliveryDays.find((d) => d.open)?.date ?? '';
  const [pickedDate, setPickedDate] = useState('');
  const date = pickedDate || (distributor ? firstOpen : seoulDate(1));
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const catalog = useLoad(
    () =>
      supplierId
        ? get<{ items: Item[] }>(
            `/market/suppliers/${supplierId}/catalog?q=${encodeURIComponent(query)}`,
          )
        : Promise.resolve({ items: [] as Item[] }),
    [supplierId, query],
  );
  const [qty, setQty] = useState<Record<string, number>>({});
  const [names, setNames] = useState<Record<string, Item>>({});
  const [reviewing, setReviewing] = useState(false);
  const act = useAction();

  const lines = Object.entries(qty).filter(([, n]) => n > 0);
  const total = useMemo(
    () => lines.reduce((s, [id, n]) => s + (names[id]?.yourPrice ?? 0) * n, 0),
    [lines, names],
  );
  const min = supplier?.terms.minOrderValue ?? null;
  const short = min !== null && total < min;

  const setLine = (i: Item, n: number) => {
    setNames({ ...names, [i.id]: i });
    setQty({ ...qty, [i.id]: Math.max(0, Math.floor(n)) });
  };

  async function place() {
    const ok = await act.run(() =>
      post('/orders', {
        providerId: supplierId,
        deliveryDate: date,
        lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (!ok) return;
    if (onPlaced) {
      setQty({});
      setReviewing(false);
      onPlaced();
    } else router.push('/app/orders');
  }

  return (
    <div className="stack">
      {fixed ? null : (
        <PageHead
          title={t('New order')}
          sub={t('You pay your own price, for what is actually delivered.')}
        />
      )}
      <Loaded
        state={suppliers}
        isEmpty={() => !approved.length}
        empty={t('No suppliers yet. Find a distributor under Suppliers.')}
      >
        {() => (
          <>
            <section className="stack" style={{ gap: 8 }} hidden={Boolean(fixed)}>
              <h2 className="group-name">{t('Supplier')}</h2>
              <div className="list">
                {approved.map((s) => {
                  const on = s.organization.id === supplierId;
                  return (
                    <button
                      key={s.organization.id}
                      type="button"
                      className="list-row as-button"
                      aria-pressed={on}
                      onClick={() => {
                        setChosen(s.organization.id);
                        setPickedDate('');
                        setQty({});
                        setReviewing(false);
                      }}
                    >
                      <span className="ico">
                        <Icon name={s.organization.type === 'distributor' ? 'truck' : 'store'} />
                      </span>
                      <span className="grow">
                        <b>{s.organization.name}</b>
                        <span className="muted small">
                          {s.organization.type === 'distributor'
                            ? termsText(s.terms)
                            : s.organization.typeLabel}
                        </span>
                      </span>
                      {s.tier ? <span className="pill">{s.tier.name}</span> : null}
                      {on ? <Icon name="check" /> : null}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="stack" style={{ gap: 8 }}>
              <h2 className="group-name">{t('Delivery day')}</h2>
              {distributor ? (
                supplier?.nextDeliveryDays.length ? (
                  <div className="list">
                    {supplier.nextDeliveryDays.slice(0, 6).map((d) => (
                      <button
                        key={d.date}
                        type="button"
                        className="list-row as-button"
                        disabled={!d.open}
                        aria-pressed={d.date === date}
                        onClick={() => setPickedDate(d.date)}
                      >
                        <span className="ico">
                          <Icon name="cal" />
                        </span>
                        <span className="grow">
                          <b>{dayLabel(d.date)}</b>
                          <span className="muted small">
                            {d.open
                              ? t('Order by {date} {time}', {
                                  date: dayLabel(d.orderBy.date),
                                  time: d.orderBy.time,
                                })
                              : t('Orders closed')}
                          </span>
                        </span>
                        {d.date === date ? <Icon name="check" /> : null}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="empty">
                    {t('This supplier has no delivery days for you yet.')}
                  </div>
                )
              ) : (
                <div className="card">
                  <label>
                    {t('Delivery date')}
                    <input
                      type="date"
                      value={date}
                      min={seoulDate()}
                      onChange={(e) => setPickedDate(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </section>

            <section className="stack" style={{ gap: 8 }}>
              <h2 className="group-name">{t('Items')}</h2>
              <div className="card stack">
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t('Search name or code')}
                  aria-label={t('Search the catalog')}
                />
                <Scanner onCode={(c) => setQ(c)} />
              </div>
              <Loaded
                state={catalog}
                isEmpty={(d) => !d.items.length}
                empty={t('No products match.')}
              >
                {(d) => (
                  <div className="list">
                    {d.items.map((i) => (
                      <div
                        key={i.id}
                        className="list-row"
                        data-testid={`item-${i.name}`}
                        style={{ opacity: i.available ? 1 : 0.5 }}
                      >
                        <span className="grow">
                          <b>{i.name}</b>
                          <span className="muted small row" style={{ gap: 6 }}>
                            <HalalPill status={i.halalStatus} />
                            {i.available ? (
                              <>
                                <span>{won(i.yourPrice)}</span>
                                {i.anchorPrice && i.yourPrice && i.yourPrice < i.anchorPrice ? (
                                  <s>{won(i.anchorPrice)}</s>
                                ) : null}
                              </>
                            ) : (
                              <span>{t('Unavailable')}</span>
                            )}
                          </span>
                        </span>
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
                      </div>
                    ))}
                  </div>
                )}
              </Loaded>
            </section>

            {reviewing && lines.length ? (
              <section className="card stack" data-testid="review">
                <h2 style={{ margin: 0 }}>{t('Review order')}</h2>
                <span className="muted small">
                  {supplier?.organization.name} {t('· delivery')} {date ? dayLabel(date) : '—'}
                </span>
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
                <button disabled={act.busy || short || !date} onClick={() => void place()}>
                  {act.busy ? t('Placing…') : t('Place order')}
                </button>
                <ErrorNote error={act.error} />
              </section>
            ) : null}

            <div className="order-bar">
              <div>
                <b>{t('{n} lines', { n: lines.length })}</b>
                <div className="small">{won(total)}</div>
              </div>
              <button
                disabled={!lines.length || !date}
                onClick={() => {
                  setReviewing(true);
                  setTimeout(
                    () =>
                      document
                        .querySelector('[data-testid=review]')
                        ?.scrollIntoView({ behavior: 'smooth' }),
                    50,
                  );
                }}
              >
                {t('Review')}
              </button>
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}
