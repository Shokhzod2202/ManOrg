'use client';
import { useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../../components/ui';
import { get, put } from '../../../../lib/api';
import { seoulDate } from '../../../../lib/format';
import { mark, t } from '../../../../lib/i18n';
import { useAction, useLoad } from '../../../../lib/use-load';

interface Line {
  productId: string;
  name: string;
  quantity: number;
  available: boolean;
}
interface Standing {
  supplier: { id: string; name: string };
  deliveryWeekdays: number[];
  enabled: boolean;
  weekdays: number[];
  lines: Line[];
  version: number;
  lastDraftedFor: string | null;
}

const DAYS = [
  mark('Sun'),
  mark('Mon'),
  mark('Tue'),
  mark('Wed'),
  mark('Thu'),
  mark('Fri'),
  mark('Sat'),
];

/**
 * Decided 2026-12-10 (owner): a store's repeating order per distributor. Before each matching
 * delivery day it becomes a saved order to check and place; it is never placed on its own.
 */
export default function StandingOrdersPage() {
  const s = useLoad(() => get<{ items: Standing[] }>('/standing-orders'));
  return (
    <div className="stack" data-testid="standing-orders">
      <PageHead
        title={t('Standing orders')}
        sub={t('The same order every week. We get it ready for you to check and place.')}
      />
      <Loaded
        state={s}
        isEmpty={(v) => !v.items.length}
        empty={t('No distributors yet. Standing orders work with distributors.')}
      >
        {(v) => (
          <>
            {v.items.map((it) => (
              <Editor
                key={`${it.supplier.id}${it.version}`}
                it={it}
                onSaved={(next) => s.setData(next)}
              />
            ))}
          </>
        )}
      </Loaded>
    </div>
  );
}

function Editor({ it, onSaved }: { it: Standing; onSaved: (v: { items: Standing[] }) => void }) {
  const [enabled, setEnabled] = useState(it.version === 0 ? true : it.enabled);
  const [days, setDays] = useState(it.weekdays);
  const [lines, setLines] = useState(it.lines);
  const [saved, setSaved] = useState(false);
  const [filled, setFilled] = useState(false);
  const act = useAction();
  const allowed = (d: number) => !it.deliveryWeekdays.length || it.deliveryWeekdays.includes(d);
  /** IKEA: start from what the store usually orders, then adjust. */
  const fromUsual = () =>
    act.run(async () => {
      const usual = await get<{ items: { productId: string; quantity: number; name?: string }[] }>(
        `/market/suppliers/${it.supplier.id}/usual?date=${seoulDate(1)}`,
      );
      const names = await get<{ items: { id: string; name: string }[] }>(
        `/market/suppliers/${it.supplier.id}/catalog`,
      ).catch(() => ({ items: [] }));
      const nameOf = new Map(names.items.map((p) => [p.id, p.name]));
      setLines(
        usual.items.map((u) => ({
          productId: u.productId,
          name: nameOf.get(u.productId) ?? u.name ?? '',
          quantity: u.quantity,
          available: true,
        })),
      );
      setFilled(true);
    });
  const save = () =>
    act.run(async () => {
      onSaved(
        await put<{ items: Standing[] }>(`/standing-orders/${it.supplier.id}`, {
          version: it.version,
          enabled,
          weekdays: days,
          lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        }),
      );
      setSaved(true);
    });
  return (
    <section className="card stack" data-testid="standing">
      <h2>{it.supplier.name}</h2>
      <label className="switch-row">
        <span>{t('Repeat this order')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
      </label>
      <div className="chip-row" role="group" aria-label={t('Delivery days')}>
        {DAYS.map((d, i) =>
          allowed(i) ? (
            <button
              key={d}
              type="button"
              className={days.includes(i) ? 'chip on' : 'chip'}
              aria-pressed={days.includes(i)}
              onClick={() =>
                setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i].sort())
              }
            >
              {t(d)}
            </button>
          ) : null,
        )}
      </div>
      {lines.length ? (
        <div className="list">
          {lines.map((l, i) => (
            <div key={l.productId} className="list-row row between">
              <span className={l.available ? '' : 'muted'}>
                {l.name || t('Product')}
                {!l.available ? ` · ${t('not available now')}` : ''}
              </span>
              <span className="row">
                <input
                  aria-label={t('Quantity')}
                  inputMode="numeric"
                  style={{ width: 72 }}
                  value={l.quantity}
                  onChange={(e) => {
                    const q = Number(e.target.value.replace(/\D/g, '')) || 0;
                    setLines(lines.map((x, j) => (j === i ? { ...x, quantity: q } : x)));
                  }}
                />
                <button
                  type="button"
                  className="small-btn ghost"
                  aria-label={t('Remove')}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted small">{t('No products yet. Start from your usual order.')}</p>
      )}
      {filled ? (
        <p className="muted small">
          {t('Filled from your usual order. Change anything, then save.')}
        </p>
      ) : null}
      {it.lastDraftedFor ? (
        <p className="muted small">
          {t('Last made ready for {date}', { date: it.lastDraftedFor })}
        </p>
      ) : null}
      <ErrorNote error={act.error} />
      {saved ? <p className="notice ok">{t('Saved')}</p> : null}
      <div className="chip-row">
        <button
          type="button"
          disabled={act.busy || lines.some((l) => l.quantity < 1)}
          onClick={() => void save()}
          data-testid="standing-save"
        >
          {t('Save')}
        </button>
        <button
          type="button"
          className="ghost"
          disabled={act.busy}
          onClick={() => void fromUsual()}
          data-testid="standing-usual"
        >
          {t('Use my usual order')}
        </button>
      </div>
    </section>
  );
}
