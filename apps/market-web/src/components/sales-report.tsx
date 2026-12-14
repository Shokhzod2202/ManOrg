'use client';
import Link from 'next/link';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Loaded } from './ui';
import { get } from '../lib/api';
import { seoulDate, won } from '../lib/format';
import { intl, mark, t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';

type Period = 'today' | 'week' | 'month';
interface Sum {
  total: number;
  units: number;
  profit: number;
}
export interface SalesReport extends Sum {
  period: Period;
  from: string;
  to: string;
  unpricedUnits: number;
  vat: number;
  cost: number;
  costedTotal: number;
  uncostedUnits: number;
  previous: Sum & { from: string; to: string };
  days: (Sum & { date: string })[];
  products: (Sum & { productId: string; name: string })[];
}

const PERIODS: [Period, string][] = [
  ['today', mark('Today')],
  ['week', mark('7 days')],
  ['month', mark('This month')],
];
const AGAINST: Record<Period, string> = {
  today: mark('yesterday'),
  week: mark('the 7 days before'),
  month: mark('the same days last month'),
};

export function reducedMotion() {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** A number that counts up to its value (eased), at once when motion is reduced. */
export function useCountUp(value: number, ms = 1100) {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));
  useEffect(() => {
    if (reducedMotion()) {
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);
  return shown;
}

const dayLabel = (iso: string, month: boolean) =>
  new Intl.DateTimeFormat(intl(), month ? { day: 'numeric' } : { weekday: 'short' }).format(
    new Date(`${iso}T00:00:00Z`),
  );

/**
 * The days as 3D bars that rise one after another; the last (today) is highlighted.
 * Decided 2026-12-11 (owner): tapping a bar picks that day and shows what sold on it.
 */
function Bars3D({
  r,
  picked,
  onPick,
}: {
  r: SalesReport;
  picked: string | null;
  onPick: (date: string | null) => void;
}) {
  const month = r.period === 'month';
  const max = Math.max(1, ...r.days.map((d) => d.total));
  const last = r.days.length - 1;
  const lit = picked ? r.days.findIndex((d) => d.date === picked) : last;
  // Decided 2026-12-14 (issue #52): just after midnight today has no sales yet. Its bar is a soft
  // placeholder with a note, not a flat grey slab that reads as a broken chart.
  const today = seoulDate();
  return (
    <div
      className={`s3d${month ? ' s3d-month' : ''}${picked ? ' s3d-picking' : ''}`}
      role="group"
      aria-label={t('Sales by day')}
      data-testid="sales-bars"
    >
      <div className="s3d-stage">
        {r.days.map((d, i) => (
          <button
            type="button"
            key={d.date}
            className="s3d-col"
            style={{ '--h': `${(d.total / max) * 100}%`, '--i': i } as CSSProperties}
            aria-pressed={picked === d.date}
            aria-label={`${longDay(d.date)} · ${won(d.total)}`}
            onClick={() => onPick(picked === d.date ? null : d.date)}
            data-testid={`sales-day-${d.date}`}
          >
            {i === lit && (d.total > 0 || picked) ? (
              <span className="s3d-tip">{won(d.total)}</span>
            ) : i === lit && d.date === today ? (
              <span className="s3d-tip s3d-tip-soft">{t('No sales yet today')}</span>
            ) : null}
            <div
              className={`s3d-bar${i === lit ? ' now' : ''}${
                d.total ? '' : d.date === today && !picked ? ' waiting' : ' zero'
              }`}
              title={`${dayLabel(d.date, month)} · ${won(d.total)}`}
            />
          </button>
        ))}
      </div>
      <div className="s3d-floor" />
      <div className="s3d-labels">
        {r.days.map((d, i) => (
          <span key={d.date} className={i === lit ? 'now' : ''}>
            {!month || i === lit || i === last || (i + 1) % 5 === 0 || i === 0
              ? dayLabel(d.date, month)
              : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

const longDay = (iso: string) =>
  new Intl.DateTimeFormat(intl(), { weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${iso}T00:00:00Z`),
  );

interface DayRow {
  key: string;
  label: string;
  total: number;
  units: number;
  profit: number;
}

/** One picked day: its total, items sold and best sellers, and the full report for that day. */
function DayDetail({ date, onClose }: { date: string; onClose: () => void }) {
  // Decided 2026-12-14 (issue #52): the day card slides into view when a bar is tapped.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({
      block: 'nearest',
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
  }, [date]);
  const day = useLoad(
    () =>
      get<{ total: number; units: number; rows: DayRow[] }>(
        `/market/sales/breakdown?by=product&from=${date}&to=${date}`,
      ),
    [date],
  );
  return (
    <div className="sales-day card-inset stack" data-testid="sales-day" ref={box} key={date}>
      <div className="row between">
        <b>{longDay(date)}</b>
        <button
          type="button"
          className="sales-day-close"
          onClick={onClose}
          data-testid="sales-day-close"
        >
          <span aria-hidden="true">✕</span>
          {t('Hide')}
        </button>
      </div>
      <Loaded state={day}>
        {(d) => (
          <>
            <div className="row between">
              <span className="sales-day-total">{won(d.total)}</span>
              <span className="muted small">{t('{n} sold', { n: d.units.toLocaleString() })}</span>
            </div>
            {d.rows.length ? (
              // Decided 2026-12-14 (owner): a picked day's best sellers use the same gradient bars,
              // share of sales and profit as Best sellers, not a plain list.
              <div className="stack" style={{ gap: 12 }}>
                {d.rows.slice(0, 5).map((p, i) => (
                  <MoneyBar
                    key={p.key}
                    label={`${p.label} · ${p.units.toLocaleString()}`}
                    value={won(p.total)}
                    share={p.total / (d.rows[0]?.total || 1)}
                    delay={150 + i * 120}
                    note={
                      d.total > 0 && p.total > 0
                        ? [
                            t('{pct}% of sales', { pct: Math.round((p.total / d.total) * 100) }),
                            p.profit ? t('profit {amount}', { amount: won(p.profit) }) : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : undefined
                    }
                  />
                ))}
              </div>
            ) : (
              <span className="muted small">{t('Nothing sold on this day.')}</span>
            )}
          </>
        )}
      </Loaded>
      <Link href={`/app/reports?by=hour&from=${date}&to=${date}`} data-testid="sales-day-report">
        {t('This day by hour and product →')}
      </Link>
    </div>
  );
}

/** A money bar that fills from empty to its share. */
function MoneyBar({
  label,
  value,
  share,
  note,
  tone,
  delay = 0,
}: {
  label: string;
  value: string;
  share: number;
  note?: string;
  tone?: 'up' | 'down';
  delay?: number;
}) {
  return (
    <div className="mbar">
      <div className="mbar-head">
        <span className="mbar-label">{label}</span>
        <b>{value}</b>
      </div>
      <div className="mbar-track">
        <div
          className={`mbar-fill${tone ? ` ${tone}` : ''}`}
          style={
            {
              '--w': `${Math.max(0, Math.min(100, share * 100))}%`,
              '--d': `${delay}ms`,
            } as CSSProperties
          }
        />
      </div>
      {note ? <div className="muted small">{note}</div> : null}
    </div>
  );
}

function Report({ r }: { r: SalesReport }) {
  const total = useCountUp(r.total);
  const prev = r.previous.total;
  const change = prev > 0 ? Math.round(((r.total - prev) / prev) * 100) : null;
  const against = t(AGAINST[r.period]);
  const top = r.products[0]?.total || 1;
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div className="stack sales-body">
      <div className="sales-hero">
        <div>
          <div className="sales-total">{won(total)}</div>
          <div className="muted small">{t('{n} sold', { n: r.units.toLocaleString() })}</div>
        </div>
        {change !== null ? (
          <span className={`pill ${change >= 0 ? 'ok' : 'bad'}`}>
            {`${change >= 0 ? '▲' : '▼'} ${Math.abs(change)}%`}
          </span>
        ) : null}
      </div>
      <Bars3D r={r} picked={picked} onPick={setPicked} />
      {picked ? <DayDetail date={picked} onClose={() => setPicked(null)} /> : null}
      {r.costedTotal > 0 ? (
        <MoneyBar
          label={t('Profit')}
          value={won(r.profit)}
          share={r.profit / r.costedTotal}
          tone={r.profit < 0 ? 'down' : 'up'}
          note={t('{pct}% of {sales} sold: {vat} VAT and {cost} paid to suppliers taken off.', {
            pct: Math.round((r.profit / r.costedTotal) * 100),
            sales: won(r.costedTotal),
            vat: won(r.vat),
            cost: won(r.cost),
          })}
        />
      ) : null}
      <MoneyBar
        label={t('Against {when}', { when: against })}
        value={won(prev)}
        share={prev > 0 ? r.total / prev : 0}
        tone={prev > 0 && r.total < prev ? 'down' : 'up'}
        note={
          prev === 0
            ? t('No sales {when} to compare with.', { when: against })
            : r.total >= prev
              ? t('{amount} more than {when}.', { amount: won(r.total - prev), when: against })
              : t('{amount} to go to match {when}.', { amount: won(prev - r.total), when: against })
        }
      />
      {r.products.length ? (
        <div className="stack" style={{ gap: 12 }}>
          <h3 className="sales-sub">{t('Best sellers')}</h3>
          {r.products.map((p, i) => (
            <MoneyBar
              key={p.productId}
              label={`${p.name} · ${p.units.toLocaleString()}`}
              value={won(p.total)}
              share={p.total / top}
              delay={250 + i * 120}
              note={
                r.total > 0 && p.total > 0
                  ? [
                      t('{pct}% of sales', { pct: Math.round((p.total / r.total) * 100) }),
                      p.profit ? t('profit {amount}', { amount: won(p.profit) }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : undefined
              }
            />
          ))}
        </div>
      ) : null}
      {r.uncostedUnits > 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {t(
            '{n} sold items have no bought price, so they are not in the profit. Take deliveries into stock from Invoices to keep what you paid.',
            { n: r.uncostedUnits },
          )}
        </p>
      ) : null}
      {r.unpricedUnits > 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          {t('{n} sold items have no price, so they are not in the money.', {
            n: r.unpricedUnits,
          })}{' '}
          <Link href="/app/products">{t('Set prices')}</Link>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Decided 2026-12-09 (owner): a store admin's sales on Today, in place of "Arriving today". The
 * money comes from what was recorded as Sold, at each item's price then.
 */
export function SalesCard() {
  const [period, setPeriod] = useState<Period>('today');
  const report = useLoad(() => get<SalesReport>(`/market/sales/report?period=${period}`), [period]);
  // Decided 2026-12-14 (issue #52): the bars rise again when the app comes back to the front, as
  // they do when Today is opened or the period or date changes (the report is keyed on them).
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let hiddenAt = 0;
    const back = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      // Not after a quick switch, which would also close a day picked a moment ago.
      else if (hiddenAt && Date.now() - hiddenAt > 30_000) setShown((n) => n + 1);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);
  return (
    <section className="card stack sales-card">
      <h2 style={{ margin: 0 }}>{t('Sales')}</h2>
      <div className="seg" role="tablist" aria-label={t('Sales period')}>
        {PERIODS.map(([p, label]) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={period === p}
            className={period === p ? 'on' : ''}
            onClick={() => setPeriod(p)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <Loaded
        state={report}
        isEmpty={(r) => r.units === 0 && r.previous.units === 0 && !r.days.some((d) => d.units)}
        empty={t('No sales recorded yet. Record what sells with Sold on the Scan tab.')}
      >
        {(r) => <Report key={`${r.period}:${r.from}:${r.to}:${shown}`} r={r} />}
      </Loaded>
      <Link href="/app/reports" data-testid="sales-all-reports">
        {t('By hour, day, month or product')} →
      </Link>
    </section>
  );
}
