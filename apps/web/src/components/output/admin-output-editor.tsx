'use client';

import { useEffect, useState } from 'react';
import { type ApiError, formatDate, formatMinutes, put, type Schemas, today } from '../../lib/api';
import { t } from '../../lib/i18n';
import { sortProducts, useProductSort } from '../../lib/product-sort';
import { toast } from '../../lib/toast';
import { useApi } from '../../lib/use-api';
import { Empty, ErrorBox, Loading } from '../ui';

type Day = Schemas['OutputDay'];
type Qty = Record<string, Record<string, number>>;

/**
 * Decided 2026-12-06: an admin logs one employee's output for any past day, or corrects what is
 * saved: their own lines and the team lines they logged. Saving replaces the day's numbers; every
 * number the admin changed shows "by {admin}" afterwards. A teammate's team line is corrected on
 * the teammate's own day.
 */
export function AdminOutputEditor({
  employeeId,
  name,
  date: startDate,
  onClose,
  onOpenPerson,
}: {
  employeeId: string;
  name: string;
  date: string;
  onClose: () => void;
  /** Opens another person's day (the teammate who logged a team line). */
  onOpenPerson?: (id: string, date: string) => void;
}) {
  const [date, setDate] = useState(startDate);
  const [mode, setMode] = useState('personal');
  const [qty, setQty] = useState<Qty>({});
  const [cleaning, setCleaning] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);
  const [productSort] = useProductSort();
  const products = useApi<{ items: Schemas['Product'][] }>(`/employees/${employeeId}/products`);
  const teams = useApi<{ items: Schemas['Team'][] }>(`/teams?employee_id=${employeeId}`);
  const history = useApi<Schemas['OutputHistory']>(
    `/output?employee_id=${employeeId}&from=${date}&to=${date}`,
  );
  const day: Day | undefined = history.data?.days.find((d) => d.date === date);

  // The boxes start from what is saved for the day.
  useEffect(() => {
    if (!history.data) return;
    const next: Qty = { personal: {} };
    day?.personal.forEach((l) => (next.personal![l.productId] = l.quantity));
    day?.team
      .filter((l) => l.loggedBy === employeeId)
      .forEach((l) => {
        next[l.team.id] ??= {};
        next[l.team.id]![l.productId] = l.quantity;
      });
    setQty(next);
    setCleaning(day?.cleaningMinutes ?? 0);
  }, [history.data, date]);

  // Products already on the day stay listed even if no longer assigned.
  const assigned = products.data?.items ?? [];
  const extra = [...(day?.personal ?? []), ...(day?.team ?? [])]
    .filter((l) => !assigned.some((p) => p.id === l.productId))
    .filter((l, i, all) => all.findIndex((x) => x.productId === l.productId) === i)
    .map((l) => ({ id: l.productId, name: l.name }));
  const list = [
    ...sortProducts(assigned, productSort, (p) => ({
      name: p.name,
      sortOrder: p.sortOrder,
      typeName: p.type?.name ?? null,
    })).map((p) => ({ id: p.id, name: p.name })),
    ...extra,
  ];
  // Team lines from the teams the person logged in, plus every team they belong to.
  const teamTabs = [
    ...(teams.data?.items ?? []).map((tm) => ({ id: tm.id, name: tm.name })),
    ...(day?.team ?? [])
      .filter((l) => l.loggedBy === employeeId)
      .map((l) => l.team)
      .filter((tm) => !(teams.data?.items ?? []).some((x) => x.id === tm.id)),
  ].filter((tm, i, all) => all.findIndex((x) => x.id === tm.id) === i);
  const fromTeammates = (day?.team ?? []).filter((l) => l.loggedBy !== employeeId);
  const current = qty[mode] ?? {};
  const changedBy = (productId: string) =>
    mode === 'personal'
      ? day?.personal.find((l) => l.productId === productId)?.enteredBy
      : day?.team.find(
          (l) => l.team.id === mode && l.productId === productId && l.loggedBy === employeeId,
        )?.enteredBy;

  async function save() {
    if (busy) return;
    setErr(null);
    const lines = Object.entries(qty).flatMap(([key, m]) =>
      Object.entries(m)
        .filter(([, q]) => q > 0)
        .map(([productId, quantity]) => ({
          productId,
          quantity,
          teamId: key === 'personal' ? null : key,
        })),
    );
    setBusy(true);
    try {
      await put(`/output/${date}?employee_id=${employeeId}`, {
        lines,
        cleaningMinutes: cleaning,
      });
      toast.ok(t('Output saved'), `${name}, ${formatDate(date)}`);
      onClose();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  const loading = (products.loading && !products.data) || (history.loading && !history.data);
  return (
    <div className="stack" style={{ gap: 14 }} data-testid="admin-output-editor">
      <div className="viewbar">
        <button type="button" className="btn ghost small-btn" onClick={onClose}>
          ← {t('Back')}
        </button>
        <input
          className="input"
          type="date"
          value={date}
          max={today()}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          aria-label={t('Date')}
        />
      </div>
      <section className="card stack" style={{ gap: 6 }}>
        <h2 style={{ margin: 0 }}>{t('Output of {name}', { name })}</h2>
        <span className="muted small">
          {day && (day.personal.length || day.team.length)
            ? t(
                'Correcting the saved numbers for {date}. Saving replaces them, and the numbers you change show your name.',
                { date: formatDate(date) },
              )
            : t('Nothing is logged for {date} yet. What you save shows your name.', {
                date: formatDate(date),
              })}
        </span>
      </section>
      {loading ? <Loading /> : null}
      <ErrorBox error={products.error ?? history.error ?? teams.error ?? err} />
      {teamTabs.length ? (
        <div className="tabs" role="tablist" aria-label={t('Log for')}>
          <button
            role="tab"
            aria-selected={mode === 'personal'}
            className={mode === 'personal' ? 'on' : ''}
            onClick={() => setMode('personal')}
          >
            {t('Alone')}
          </button>
          {teamTabs.map((tm) => (
            <button
              key={tm.id}
              role="tab"
              aria-selected={mode === tm.id}
              className={mode === tm.id ? 'on' : ''}
              onClick={() => setMode(tm.id)}
            >
              {t('Team {name}', { name: tm.name })}
            </button>
          ))}
        </div>
      ) : null}
      {mode !== 'personal' ? (
        <p className="muted center small">
          {t('Team numbers are counted once and shared equally: {names}.', {
            names:
              teams.data?.items
                .find((tm) => tm.id === mode)
                ?.members.map((m) => m.name)
                .join(', ') ??
              day?.team
                .find((l) => l.team.id === mode)
                ?.members.map((m) => m.name)
                .join(', ') ??
              '',
          })}
        </p>
      ) : null}
      {products.data && !list.length ? (
        <Empty>{t('No products are assigned to {name} yet.', { name })}</Empty>
      ) : null}
      {list.length && !loading ? (
        <div className="card output-form editing" style={{ padding: 8 }}>
          {list.map((p) => {
            const by = changedBy(p.id);
            return (
              <div key={p.id} className="row between output-line">
                <span>
                  {p.name}
                  {by ? (
                    <span className="muted small" data-testid="entered-by">
                      {' '}
                      · {t('by {name}', { name: by.name })}
                    </span>
                  ) : null}
                </span>
                <input
                  className="input qty"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={t('{name} made', { name: p.name })}
                  placeholder="0"
                  value={current[p.id] || ''}
                  onChange={(e) =>
                    setQty({
                      ...qty,
                      [mode]: {
                        ...current,
                        [p.id]: Math.max(0, Math.round(Number(e.target.value))),
                      },
                    })
                  }
                />
              </div>
            );
          })}
          <div className="row between" style={{ padding: '10px 8px' }}>
            <span>
              {t('Cleaning')} <span className="muted small">({t('minutes')})</span>
            </span>
            <span className="row" style={{ gap: 6 }}>
              <input
                className="input qty"
                type="number"
                min={0}
                max={1440}
                step={5}
                inputMode="numeric"
                placeholder="0"
                value={cleaning || ''}
                onChange={(e) =>
                  setCleaning(Math.min(1440, Math.max(0, Math.round(Number(e.target.value)))))
                }
                aria-label={t('Cleaning minutes')}
              />
              <span className="muted small">{t('min')}</span>
            </span>
          </div>
        </div>
      ) : null}
      {fromTeammates.length ? (
        <section className="card stack" style={{ gap: 6 }}>
          <b>{t('Logged with {name} by teammates', { name })}</b>
          {fromTeammates.map((l) => {
            const logger = l.members.find((m) => m.id === l.loggedBy)?.name ?? '';
            return (
              <span key={`${l.team.id}${l.productId}`} className="row between wrap">
                <span>
                  {l.name} <b>{l.quantity}</b>{' '}
                  <span className="muted small">· {t('by {name}', { name: logger })}</span>
                </span>
                {onOpenPerson ? (
                  <button
                    type="button"
                    className="btn ghost small-btn"
                    onClick={() => onOpenPerson(l.loggedBy, date)}
                  >
                    {t('Correct on {name}’s day', { name: logger })}
                  </button>
                ) : null}
              </span>
            );
          })}
        </section>
      ) : null}
      <button
        className="btn big"
        onClick={() => void save()}
        disabled={busy || loading || !list.length}
        data-testid="admin-save-output"
      >
        {busy ? t('Saving…') : t('Save output')}
      </button>
      {day ? (
        <span className="muted small center">
          {t('Saved now: {items} items, expected {expected}, cleaning {n} min.', {
            items: Math.round(day.creditedQuantity * 10) / 10,
            expected: formatMinutes(Math.round(day.expectedMinutes)),
            n: day.cleaningMinutes,
          })}
        </span>
      ) : null}
    </div>
  );
}
