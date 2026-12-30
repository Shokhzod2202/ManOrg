'use client';
import Link from 'next/link';
import { useState } from 'react';
import { get, put } from '../lib/api';
import { seoulDate, shortDate } from '../lib/format';
import { t } from '../lib/i18n';
import { kakaoRoute, kakaoSearch, kakaoTo } from '../lib/route-links';
import { useSession } from '../lib/session';
import { useAction, useLoad } from '../lib/use-load';
import { RouteMap } from './route-map';
import { ErrorNote, Loaded, PageHead } from './ui';

interface Unplaced {
  orderId: string;
  store: { id: string; name: string; address: string | null };
  time: string | null;
  delivered: boolean;
  products: number;
  units: number;
}
interface Stop extends Unplaced {
  latitude: number;
  longitude: number;
  addedLater: boolean;
}
interface Route {
  date: string | null;
  days: { date: string; stops: number }[];
  drivers: { id: string; name: string; stops: number }[];
  start: { name: string; latitude: number; longitude: number } | null;
  arranged: boolean;
  metres: number;
  stops: Stop[];
  unplaced: Unplaced[];
}

const spot = (s: Stop) => ({
  name: s.store.name,
  latitude: s.latitude,
  longitude: s.longitude,
  delivered: s.delivered,
});

/**
 * Decided 2026-12-30: a day's deliveries in the order to drive them, for the office and the driver.
 * The order is a guess in straight lines: a person can put the stops in their own order, and
 * KakaoMap does the real roads. A driver who has stops opens on their own.
 */
export function DeliveryRoute() {
  const { me, org } = useSession();
  const admin = org?.role === 'admin';
  const [date, setDate] = useState<string | null>(null);
  // Nothing picked yet: a driver's own stops when there are any.
  const [picked, setPicked] = useState<string | null>(null);
  const [mine, setMine] = useState<string[] | null>(null);
  const act = useAction();
  const day = date ? `date=${date}&` : '';
  const meId = me?.id ?? '';
  const state = useLoad(async () => {
    if (picked === null) {
      const all = await get<Route>(`/orders/route?${day}`);
      return all.drivers.some((d) => d.id === meId)
        ? { ...(await get<Route>(`/orders/route?${day}driver_id=${meId}`)), driver: meId }
        : { ...all, driver: '' };
    }
    return {
      ...(await get<Route>(`/orders/route?${day}${picked ? `driver_id=${picked}` : ''}`)),
      driver: picked,
    };
  }, [day, picked, meId]);
  const today = seoulDate();
  const dayName = (d: string) => (d === today ? t('Today') : shortDate(d));
  const save = (r: Route, order: 'mine' | 'shortest', orderIds: string[]) =>
    act.run(async () => {
      await put('/orders/route', { date: r.date, order, orderIds });
      await state.reload();
      setMine(null);
    });

  return (
    <div className="stack" data-testid="delivery-route">
      <PageHead
        title={t('Delivery route')}
        sub={t('The day’s deliveries in the order to drive.')}
      />
      <Loaded
        state={state}
        isEmpty={(r) => !r.stops.length && !r.unplaced.length && !r.days.length}
        empty={t('Nothing is waiting to be delivered.')}
      >
        {(r) => {
          const byId = new Map(r.stops.map((s) => [s.orderId, s]));
          const shown = mine ? mine.flatMap((id) => byId.get(id) ?? []) : r.stops;
          const ids = shown.map((s) => s.orderId);
          const canArrange = admin || r.driver === meId;
          const move = (i: number, by: number) => {
            const next = [...ids];
            [next[i], next[i + by]] = [next[i + by]!, next[i]!];
            setMine(next);
          };
          const links = kakaoRoute(r.start, shown.filter((s) => !s.delivered).map(spot));
          const days =
            r.date && !r.days.some((d) => d.date === r.date)
              ? [{ date: r.date, stops: 0 }, ...r.days]
              : r.days;
          const clear = () => setMine(null);
          return (
            <div className="stack">
              {days.length > 1 ? (
                <div
                  className="chips"
                  role="group"
                  aria-label={t('Dates')}
                  data-testid="route-days"
                >
                  {days.map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      className={`chip-btn${r.date === d.date ? ' on' : ''}`}
                      aria-pressed={r.date === d.date}
                      onClick={() => {
                        clear();
                        setDate(d.date);
                      }}
                    >
                      {dayName(d.date)} · {d.stops}
                    </button>
                  ))}
                </div>
              ) : r.date ? (
                <b data-testid="route-day">{dayName(r.date)}</b>
              ) : null}
              {r.drivers.length ? (
                <div
                  className="chips"
                  role="group"
                  aria-label={t('Driver')}
                  data-testid="route-drivers"
                >
                  {[{ id: '', name: t('Everyone'), stops: null }, ...r.drivers].map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className={`chip-btn${r.driver === d.id ? ' on' : ''}`}
                      aria-pressed={r.driver === d.id}
                      onClick={() => {
                        clear();
                        setPicked(d.id);
                      }}
                    >
                      {d.name}
                      {d.stops === null ? '' : ` · ${d.stops}`}
                    </button>
                  ))}
                </div>
              ) : null}
              <ErrorNote error={act.error} />

              {shown.length ? (
                <section className="card stack">
                  <RouteMap start={r.start} stops={shown.map(spot)} />
                  <div className="row between">
                    <span className="muted small" data-testid="route-sum">
                      {t('{n} stops', { n: shown.length })}
                      {mine
                        ? null
                        : ` · ${t('about {km} km in straight lines', {
                            km: Math.max(1, Math.round(r.metres / 1000)),
                          })}`}
                    </span>
                    {canArrange && !mine && shown.length > 1 ? (
                      <button
                        type="button"
                        className="link small"
                        onClick={() => setMine(ids)}
                        data-testid="route-arrange"
                      >
                        {t('Arrange the stops')}
                      </button>
                    ) : null}
                  </div>
                  {mine ? null : links.length ? (
                    <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                      {links.map((l) => (
                        <a
                          key={l.href}
                          className="btn ghost small-btn"
                          href={l.href}
                          target="_blank"
                          rel="noreferrer"
                          data-testid="route-kakao"
                        >
                          {links.length === 1
                            ? t('Open in KakaoMap')
                            : l.from === l.to
                              ? t('KakaoMap: stop {n}', { n: l.from })
                              : t('KakaoMap: stops {from}–{to}', { from: l.from, to: l.to })}
                        </a>
                      ))}
                    </div>
                  ) : null}
                  {!r.start && admin ? (
                    <Link
                      href="/app/organization#location"
                      className="small"
                      data-testid="route-no-start"
                    >
                      {t('Set your own address to start the route from there')}
                    </Link>
                  ) : null}
                </section>
              ) : null}

              {shown.length ? (
                <section className="card stack">
                  {mine ? (
                    <div className="row between">
                      <span className="muted small">{t('Move the stops up or down.')}</span>
                      <span className="row" style={{ gap: 8 }}>
                        <button type="button" className="ghost small-btn" onClick={clear}>
                          {t('Cancel')}
                        </button>
                        <button
                          type="button"
                          className="small-btn"
                          disabled={act.busy}
                          onClick={() => void save(r, 'mine', ids)}
                          data-testid="route-save"
                        >
                          {t('Save')}
                        </button>
                      </span>
                    </div>
                  ) : r.arranged ? (
                    <div className="row between" data-testid="route-arranged">
                      <span className="pill">{t('In your own order')}</span>
                      {canArrange ? (
                        <button
                          type="button"
                          className="link small"
                          disabled={act.busy}
                          onClick={() => void save(r, 'shortest', ids)}
                          data-testid="route-shortest"
                        >
                          {t('Use the shortest order')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  <ol className="list route-list" data-testid="route-stops">
                    {shown.map((s, i) => (
                      <li key={s.orderId} className="list-row">
                        <span className={`route-pin${s.delivered ? ' done' : ''}`}>{i + 1}</span>
                        <StopText s={s} admin={admin} added={s.addedLater} />
                        {mine ? (
                          <span className="row" style={{ gap: 4 }}>
                            <button
                              type="button"
                              className="ghost route-move"
                              disabled={i === 0}
                              aria-label={t('Move {name} up', { name: s.store.name })}
                              onClick={() => move(i, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="ghost route-move"
                              disabled={i === shown.length - 1}
                              aria-label={t('Move {name} down', { name: s.store.name })}
                              onClick={() => move(i, 1)}
                            >
                              ↓
                            </button>
                          </span>
                        ) : s.delivered ? (
                          <span className="pill ok">{t('Delivered')}</span>
                        ) : (
                          <a
                            className="small"
                            href={kakaoTo(spot(s))}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {t('Directions')}
                          </a>
                        )}
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}

              {r.unplaced.length ? (
                <section className="card stack" data-testid="route-unplaced">
                  <h2 style={{ margin: 0 }}>{t('Not on the map')}</h2>
                  <p className="muted small" style={{ margin: 0 }}>
                    {t('These stores have not set their address in the app yet. Ask them to.')}
                  </p>
                  <div className="list">
                    {r.unplaced.map((s) => (
                      <div key={s.orderId} className="list-row">
                        <StopText s={s} admin={admin} />
                        {s.delivered ? (
                          <span className="pill ok">{t('Delivered')}</span>
                        ) : (
                          <a
                            className="small"
                            href={kakaoSearch(s.store.address ?? s.store.name)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {t('Search')}
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
              {!shown.length && !r.unplaced.length ? (
                <div className="empty">{t('Nothing to deliver here.')}</div>
              ) : null}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}

function StopText({ s, admin, added }: { s: Unplaced; admin: boolean; added?: boolean }) {
  return (
    <span className="grow route-stop">
      {admin ? (
        <Link href={`/app/orders/${s.orderId}`}>
          <b>{s.store.name}</b>
        </Link>
      ) : (
        <b>{s.store.name}</b>
      )}
      <span className="muted small">
        {[s.time, t('{n} pcs', { n: s.units }), s.store.address].filter(Boolean).join(' · ')}
      </span>
      {added ? <span className="pill warn">{t('New, not arranged yet')}</span> : null}
    </span>
  );
}
