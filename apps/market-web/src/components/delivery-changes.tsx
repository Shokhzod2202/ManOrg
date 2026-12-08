'use client';
import { type ReactNode, useState } from 'react';
import { ErrorNote, Loaded } from './ui';
import { get, post } from '../lib/api';
import { seoulDate, shortDate } from '../lib/format';
import { useSession } from '../lib/session';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-07 (owner): delivery corrections, as in the Bakery app. Either side (the
 * supplier's admin or the store's admin) asks to correct what a recorded delivery says came; the
 * delivery stays as it is until the other side approves or rejects. One correction at a time.
 */
export interface DeliveryRow {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: string;
  lines: { productId: string; productName: string; deliveredQuantity: number }[];
  pendingChange?: {
    id: string;
    lines: {
      productId: string;
      deliveredQuantity: number;
      productName?: string;
      added: boolean;
    }[];
    reason: string | null;
    createdAt: string;
    requestedBy?: 'provider' | 'contractor';
  } | null;
}

type Side = 'provider' | 'contractor';

/** Which side of a delivery this organization is: a distributor delivers, a store receives. */
export function useSide(): Side {
  const { org } = useSession();
  return org?.organization.type === 'distributor' ? 'provider' : 'contractor';
}

const otherName = (d: DeliveryRow, side: Side) =>
  side === 'provider' ? d.contractor.name : d.provider.name;

/** A correction waiting: the side that asked sees it waits; the other side's admin decides. */
export function PendingCorrection({ d, onDone }: { d: DeliveryRow; onDone: () => void }) {
  const side = useSide();
  const { org } = useSession();
  const act = useAction();
  const p = d.pendingChange;
  if (!p || !d.id) return null;
  const mine = (p.requestedBy ?? 'contractor') === side;
  const other = otherName(d, side);
  const decide = async (decision: 'approve' | 'reject') => {
    const r = await act.run(() =>
      post(`/deliveries/${d.id}/change-requests/${p.id}/decision`, { decision }),
    );
    if (r !== undefined) onDone();
  };
  return (
    <div className="stack notice-card change-entry" data-testid="pending-correction">
      <b>
        {mine
          ? t('Your correction is waiting for {other} to answer.', { other })
          : t('{other} asks to correct this delivery', { other })}
      </b>
      {p.reason ? <span>“{p.reason}”</span> : null}
      {p.lines.map((l) => {
        const line = d.lines.find((x) => x.productId === l.productId);
        return (
          <span key={l.productId}>
            {line?.productName ?? l.productName ?? t('Item')}: {line?.deliveredQuantity ?? 0} →{' '}
            <b>{l.deliveredQuantity}</b>
            {l.added ? (
              <>
                {' '}
                <span className="pill">{t('not ordered')}</span>
              </>
            ) : null}
          </span>
        );
      })}
      {mine ? null : org?.role === 'admin' ? (
        <div className="row">
          <button type="button" disabled={act.busy} onClick={() => void decide('approve')}>
            {t('Approve')}
          </button>
          <button
            type="button"
            className="ghost"
            disabled={act.busy}
            onClick={() => void decide('reject')}
          >
            {t('Reject')}
          </button>
        </div>
      ) : (
        <span className="muted small">{t('An admin of your business decides.')}</span>
      )}
      <ErrorNote error={act.error} />
    </div>
  );
}

/** Every correction waiting for an answer, from either side, whatever day it is for. */
export function CorrectionsWaiting({ onChanged }: { onChanged?: () => void }) {
  const side = useSide();
  // The last 8 weeks and the month ahead; the server answers at most 62 days at a time.
  const state = useLoad(async () => {
    const [past, ahead] = await Promise.all(
      [
        [-55, 0],
        [1, 31],
      ].map(([from, to]) =>
        get<{ items: DeliveryRow[] }>(
          `/deliveries?from=${seoulDate(from!)}&to=${seoulDate(to!)}&status=change_requested`,
        ),
      ),
    );
    return { items: [...past!.items, ...ahead!.items] };
  });
  const items = state.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section className="card stack" data-testid="corrections-waiting">
      <div>
        <h2 style={{ margin: 0 }}>{t('Delivery corrections')}</h2>
        <span className="muted small">
          {t('A delivery stays as it is until the other side approves the correction.')}
        </span>
      </div>
      {items.map((d) => {
        const mine = (d.pendingChange?.requestedBy ?? 'contractor') === side;
        return (
          <div key={d.id} className="stack" style={{ gap: 6 }}>
            <div className="row between wrap">
              <b>
                {otherName(d, side)} · {shortDate(d.deliveryDate)}
              </b>
              <span className={`pill ${mine ? '' : 'warn'}`}>
                {mine ? t('You asked') : t('You decide')}
              </span>
            </div>
            <PendingCorrection
              d={d}
              onDone={() => {
                void state.reload();
                onChanged?.();
              }}
            />
          </div>
        );
      })}
      <ErrorNote error={state.error} />
    </section>
  );
}

/** A product added to a correction that was not on the delivery. */
type Extra = { productId: string; name: string; qty: number };

/**
 * Ask the other side to correct a recorded delivery: the quantities start at what was recorded,
 * only the changed ones are sent, products that did not come on it can be added, and a reason is
 * needed.
 */
export function AskCorrection({ d, onDone }: { d: DeliveryRow; onDone: () => void }) {
  const side = useSide();
  const other = otherName(d, side);
  const [qty, setQty] = useState<Record<string, number>>(
    Object.fromEntries(d.lines.map((l) => [l.productId, l.deliveredQuantity])),
  );
  const [extra, setExtra] = useState<Extra[]>([]);
  const [adding, setAdding] = useState('');
  const [reason, setReason] = useState('');
  const act = useAction();
  const products = useLoad(
    () => get<{ items: { id: string; name: string }[] }>(`/deliveries/${d.id}/products`),
    [d.id],
  );
  const taken = new Set([...d.lines.map((l) => l.productId), ...extra.map((e) => e.productId)]);
  const addable = (products.data?.items ?? []).filter((p) => !taken.has(p.id));
  const lines = [
    ...d.lines
      .filter((l) => qty[l.productId] !== l.deliveredQuantity)
      .map((l) => ({ productId: l.productId, deliveredQuantity: qty[l.productId] ?? 0 })),
    ...extra
      .filter((e) => e.qty > 0)
      .map((e) => ({ productId: e.productId, deliveredQuantity: e.qty })),
  ];

  const send = async () => {
    const r = await act.run(() =>
      post(`/deliveries/${d.id}/change-requests`, { lines, reason: reason.trim() }),
    );
    if (r !== undefined) onDone();
  };

  const stepper = (label: string, value: number, set: (n: number) => void) => (
    <span className="stepper">
      <button
        type="button"
        className="ghost"
        aria-label={t('Less {label}', { label })}
        onClick={() => set(Math.max(0, value - 1))}
      >
        −
      </button>
      <input
        type="number"
        min={0}
        inputMode="numeric"
        aria-label={t('{label} delivered', { label })}
        value={value}
        onChange={(e) => set(Math.max(0, Number(e.target.value) || 0))}
      />
      <button
        type="button"
        className="ghost"
        aria-label={t('More {label}', { label })}
        onClick={() => set(value + 1)}
      >
        +
      </button>
    </span>
  );

  return (
    <div className="stack" data-testid="ask-correction">
      <b>{t('Ask {other} to correct this delivery', { other })}</b>
      <p className="muted small" style={{ margin: 0 }}>
        {t('Set what really came. Nothing changes until {other} approves.', { other })}
      </p>
      <div className="list" style={{ padding: 0 }}>
        {d.lines.map((l) => (
          <div key={l.productId} className="list-row">
            <span className="grow">
              {l.productName}
              <span className="muted small">
                {t('recorded {deliveredQuantity}', { deliveredQuantity: l.deliveredQuantity })}
              </span>
            </span>
            {stepper(l.productName, qty[l.productId] ?? 0, (n) =>
              setQty({ ...qty, [l.productId]: n }),
            )}
          </div>
        ))}
        {extra.map((e) => (
          <div key={e.productId} className="list-row" data-testid="extra-product">
            <span className="grow">
              {e.name} <span className="pill">{t('not ordered')}</span>
            </span>
            {stepper(e.name, e.qty, (n) =>
              setExtra(extra.map((x) => (x.productId === e.productId ? { ...x, qty: n } : x))),
            )}
          </div>
        ))}
      </div>
      {addable.length ? (
        <div className="row">
          <select
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            aria-label={t('Add an item that came')}
            style={{ flex: 1, minWidth: 0 }}
          >
            <option value="">{t('Add an item that came…')}</option>
            {addable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ghost"
            disabled={!adding}
            onClick={() => {
              const p = addable.find((x) => x.id === adding);
              if (!p) return;
              setExtra([...extra, { productId: p.id, name: p.name, qty: 1 }]);
              setAdding('');
            }}
          >
            {t('Add')}
          </button>
        </div>
      ) : null}
      <label>
        {t('Why?')}
        <textarea
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t('e.g. 2 boxes came damaged')}
        />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <button
          type="button"
          disabled={act.busy || !lines.length || !reason.trim()}
          onClick={() => void send()}
        >
          {t('Send to {other}', { other })}
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          {t('Cancel')}
        </button>
      </div>
    </div>
  );
}

/** Loads one recorded delivery (with product ids and any correction) by its day. */
export function DeliveryOf({
  date,
  match,
  children,
}: {
  date: string;
  match: (d: DeliveryRow) => boolean;
  children: (d: DeliveryRow, reload: () => void) => ReactNode;
}) {
  const state = useLoad(
    () => get<{ items: DeliveryRow[] }>(`/deliveries?from=${date}&to=${date}`),
    [date],
  );
  return (
    <Loaded state={state}>
      {(r) => {
        const d = r.items.find((x) => x.id && match(x));
        return d ? (
          children(d, () => void state.reload())
        ) : (
          <div className="empty">{t('This delivery is not recorded yet.')}</div>
        );
      }}
    </Loaded>
  );
}

/**
 * The correction part of a recorded delivery: the one waiting, or a button for an admin to ask
 * for one.
 */
export function Correction({
  date,
  match,
  onChanged,
}: {
  date: string;
  match: (d: DeliveryRow) => boolean;
  onChanged?: () => void;
}) {
  const { org } = useSession();
  const [asking, setAsking] = useState(false);
  if (org?.role !== 'admin') return null;
  return asking ? (
    <DeliveryOf date={date} match={match}>
      {(d, reload) =>
        d.pendingChange ? (
          <PendingCorrection
            d={d}
            onDone={() => {
              reload();
              onChanged?.();
            }}
          />
        ) : (
          <AskCorrection
            d={d}
            onDone={() => {
              setAsking(false);
              onChanged?.();
            }}
          />
        )
      }
    </DeliveryOf>
  ) : (
    <div className="row no-print">
      <button type="button" className="ghost" onClick={() => setAsking(true)}>
        {t('Ask for a correction')}
      </button>
    </div>
  );
}
