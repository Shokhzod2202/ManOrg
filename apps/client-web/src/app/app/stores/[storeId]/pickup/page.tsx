'use client';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Thumb } from '../../../../../components/cards';
import { ErrorNote, Loaded } from '../../../../../components/ui';
import { get, post } from '../../../../../lib/api';
import { won } from '../../../../../lib/format';
import { intl, t } from '../../../../../lib/i18n';
import { firstPickup, pickupDays, pickupIso } from '../../../../../lib/pickup';
import type { Card, StorePage } from '../../../../../lib/types';
import { useAction, useLoad } from '../../../../../lib/use-load';

/**
 * Roadmap "Pre-order and pickup": choose products the store shows here and a time to come. Nothing
 * is paid now. The time starts on a guess the client sees and can change.
 */
export default function Pickup() {
  const { storeId } = useParams<{ storeId: string }>();
  const router = useRouter();
  const state = useLoad(() => get<StorePage>(`/client/stores/${storeId}`), [storeId]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [now] = useState(() => Date.now());
  const [when, setWhen] = useState(() => firstPickup(now));
  const [note, setNote] = useState('');
  const act = useAction();

  const place = (lines: { productId: string; quantity: number }[]) =>
    act.run(async () => {
      await post(`/client/stores/${storeId}/pickup-orders`, {
        lines,
        pickupAt: pickupIso(when.day, when.time),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      router.push('/app/purchases');
    });
  const step = (id: string, by: number) =>
    setQty((q) => ({ ...q, [id]: Math.max(0, Math.min(99, (q[id] ?? 0) + by)) }));

  return (
    <Loaded state={state}>
      {(p) => {
        const cards = [
          ...new Map<string, Card>(
            [...p.appSales, ...p.newProducts, ...p.menu].map((c) => [c.productId, c]),
          ).values(),
        ];
        const chosen = cards.filter((c) => qty[c.productId]);
        const total = chosen.reduce((n, c) => n + (c.price ?? 0) * qty[c.productId]!, 0);
        if (!p.pickup || !cards.length)
          return (
            <div className="empty">{t('This store does not take orders for pickup now.')}</div>
          );
        return (
          <div className="stack" data-testid="pickup">
            <header>
              <h1>{t('Order for pickup')}</h1>
              <p className="muted small">{t('Pay at the store when you pick it up.')}</p>
            </header>
            <section className="card" data-testid="pickup-products">
              {cards.map((c) => (
                <div className="line" key={c.productId}>
                  <Thumb url={c.imageUrl} />
                  <div>
                    <strong>{c.name}</strong>
                    <div className="muted small">
                      {won(c.price)}
                      {c.pack ? ` · ${c.pack}` : ''}
                    </div>
                  </div>
                  <span className="qty">
                    <button
                      type="button"
                      className="ghost"
                      aria-label={`${t('One less')}: ${c.name}`}
                      onClick={() => step(c.productId, -1)}
                      disabled={!qty[c.productId]}
                    >
                      −
                    </button>
                    <span data-testid="pickup-qty">{qty[c.productId] ?? 0}</span>
                    <button
                      type="button"
                      className="ghost"
                      aria-label={`${t('One more')}: ${c.name}`}
                      onClick={() => step(c.productId, 1)}
                    >
                      +
                    </button>
                  </span>
                </div>
              ))}
            </section>
            <section className="card stack">
              <div className="pickup-when">
                <label>
                  {t('Pickup day')}
                  <select
                    value={when.day}
                    onChange={(e) => setWhen({ ...when, day: e.target.value })}
                    data-testid="pickup-day"
                  >
                    {pickupDays(now).map((d) => (
                      <option key={d} value={d}>
                        {new Date(`${d}T12:00:00+09:00`).toLocaleDateString(intl(), {
                          weekday: 'short',
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'Asia/Seoul',
                        })}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('Time')}
                  <input
                    type="time"
                    value={when.time}
                    onChange={(e) => setWhen({ ...when, time: e.target.value })}
                    data-testid="pickup-time"
                  />
                </label>
              </div>
              <label>
                {t('Note to the store (optional)')}
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
              </label>
              <ErrorNote error={act.error} />
              <button
                type="button"
                onClick={() =>
                  void place(
                    chosen.map((c) => ({ productId: c.productId, quantity: qty[c.productId]! })),
                  )
                }
                disabled={act.busy || !chosen.length || !when.time}
                data-testid="pickup-place"
              >
                {act.busy
                  ? t('Working…')
                  : chosen.length
                    ? t('Order for {amount}', { amount: won(total) })
                    : t('Choose products first')}
              </button>
              <p className="muted small">
                {t('The store tells you when it is ready. You can cancel before you pick it up.')}
              </p>
            </section>
          </div>
        );
      }}
    </Loaded>
  );
}
