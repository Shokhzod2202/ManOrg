'use client';

import { useEffect, useState } from 'react';
import { type ApiError, formatDate, formatMinutes, put, type Schemas, today } from '../../lib/api';
import { t } from '../../lib/i18n';
import { type Boxes, dayForm, outputToSave, savedTotals } from '../../lib/my-output';
import { sortProducts, useProductSort } from '../../lib/product-sort';
import { toast } from '../../lib/toast';
import { useApi } from '../../lib/use-api';
import { Empty, ErrorBox, Loading } from '../ui';

type Day = Schemas['OutputDay'];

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
  const [qty, setQty] = useState<Boxes>({});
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
    setQty(savedTotals(day, employeeId));
    setCleaning(day?.cleaningMinutes ?? 0);
  }, [history.data, date]);

  const form = dayForm(
    day,
    sortProducts(products.data?.items ?? [], productSort, (p) => ({
      name: p.name,
      sortOrder: p.sortOrder,
      typeName: p.type?.name ?? null,
    })),
    teams.data?.items ?? [],
    employeeId,
  );
  const { products: list, teams: teamTabs, fromTeammates } = form;
  const current = qty[mode] ?? {};
  async function save() {
    if (busy) return;
    setErr(null);
    const { lines } = outputToSave({
      boxes: qty,
      cleaning,
      correcting: true,
      day,
      teams: teams.data?.items ?? [],
      meId: employeeId,
    });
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
            names: teamTabs.find((tm) => tm.id === mode)?.members.join(', ') ?? '',
          })}
        </p>
      ) : null}
      {products.data && !list.length ? (
        <Empty>{t('No products are assigned to {name} yet.', { name })}</Empty>
      ) : null}
      {list.length && !loading ? (
        <div className="card output-form editing" style={{ padding: 8 }}>
          {list.map((p) => {
            const by = form.enteredBy(mode, p.id);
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
            return (
              <span key={`${l.team.id}${l.productId}`} className="row between wrap">
                <span>
                  {l.name} <b>{l.quantity}</b>{' '}
                  <span className="muted small">· {t('by {name}', { name: l.by })}</span>
                </span>
                {onOpenPerson ? (
                  <button
                    type="button"
                    className="btn ghost small-btn"
                    onClick={() => onOpenPerson(l.loggedBy, date)}
                  >
                    {t('Correct on {name}’s day', { name: l.by })}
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
