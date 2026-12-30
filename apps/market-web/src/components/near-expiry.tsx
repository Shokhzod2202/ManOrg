'use client';

import { useState } from 'react';
import { ConfirmDialog, removalLine } from './confirm-dialog';
import { ErrorNote, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { shortDate, won } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

export interface NearLot {
  lotId: string;
  product: { id: string; name: string };
  location: { name: string };
  quantity: number;
  expiresOn: string;
  daysLeft: number;
  expired: boolean;
  /** Prices are there only for people who manage products (decided 2026-12-30). */
  price?: number | null;
  sale?: { salePrice: number; until: string | null } | null;
  markdown?: {
    leftOver: number;
    percent: number;
    salePrice: number;
    until: string;
    belowCost: boolean | null;
  } | null;
}

export interface NearExpiryListData {
  windowDays: number;
  items: NearLot[];
}

/** "Expired · -3", "Today", or "4 days left". */
export function daysLeftLabel(days: number): string {
  if (days < 0) return t('Expired · {n}', { n: days });
  if (days === 0) return t('Today');
  return t('{n} days left', { n: days });
}

/** Names the batch by its expiry date. */
export function batchLine(expiresOn: string, expired: boolean): string {
  const date = shortDate(expiresOn);
  return expired
    ? t('This batch expired on {date}', { date })
    : t('Batch expires {date}', { date });
}

/**
 * Decided 2026-12-19 (owner): fixes a batch's expiry date that was logged by mistake. A small
 * "Fix date" button opens a date field prefilled with the current date; Save shows old → new
 * and sends the date the person saw, so a newer fix is never overwritten. Only the date changes.
 */
export function FixExpiry({
  lotId,
  expiresOn,
  onDone,
}: {
  lotId: string;
  expiresOn: string | null;
  onDone: () => void;
}) {
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(expiresOn ?? '');
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date !== expiresOn;
  if (!open)
    return (
      <button
        type="button"
        className="ghost"
        data-testid={`fix-expiry-${lotId}`}
        onClick={() => {
          setDate(expiresOn ?? '');
          setOpen(true);
        }}
      >
        {t('Fix date')}
      </button>
    );
  return (
    <form
      className="fix-expiry stack"
      data-testid={`fix-expiry-form-${lotId}`}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        const r = await act.run(() =>
          put(`/market/stock/lots/${lotId}/expiry`, {
            expiresOn: date,
            was: expiresOn,
            reason: t('Wrong expiry date logged'),
          }),
        );
        if (r !== undefined) {
          setOpen(false);
          onDone();
        }
      }}
    >
      <label className="small muted">
        {t('Right expiry date')}
        <input
          type="date"
          className="fix-date"
          required
          value={date}
          aria-label={t('Right expiry date')}
          data-testid={`fix-expiry-date-${lotId}`}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>
      {valid ? (
        <span className="small">
          {expiresOn ? shortDate(expiresOn) : t('No expiry date')} → <b>{shortDate(date)}</b>
        </span>
      ) : null}
      <div className="row">
        <button disabled={act.busy || !valid} data-testid={`fix-expiry-save-${lotId}`}>
          {t('Save date')}
        </button>
        <button type="button" className="ghost" disabled={act.busy} onClick={() => setOpen(false)}>
          {t('Cancel')}
        </button>
      </div>
      <ErrorNote error={act.error} />
    </form>
  );
}

/**
 * Decided 2026-12-30 (owner): a batch that would not sell out in time suggests a price cut. The
 * suggestion is grey until the person opens it; the price can be changed, and nothing goes on
 * sale before Put on sale is pressed in the form.
 */
export function PriceCut({ lot, onDone }: { lot: NearLot; onDone: () => void }) {
  const act = useAction();
  const cut = lot.markdown;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!cut || lot.price == null)
    return lot.sale ? (
      <span className="small" data-testid={`on-sale-${lot.lotId}`}>
        {lot.sale.until
          ? t('On sale for {price} until {date}', {
              price: won(lot.sale.salePrice),
              date: shortDate(lot.sale.until),
            })
          : t('On sale for {price}', { price: won(lot.sale.salePrice) })}
      </span>
    ) : null;
  const price = /^\d+$/.test(text) ? Number(text) : null;
  const valid = price !== null && price > 0 && price < lot.price;
  if (!open)
    return (
      <div className="price-cut" data-testid={`price-cut-${lot.lotId}`}>
        <span className="muted small">
          {t('About {n} may not sell in time. Suggested price: {price} (−{percent}%)', {
            n: cut.leftOver,
            price: won(cut.salePrice),
            percent: cut.percent,
          })}
        </span>
        <button
          type="button"
          className="ghost"
          data-testid={`price-cut-open-${lot.lotId}`}
          onClick={() => {
            setText(String(cut.salePrice));
            setOpen(true);
          }}
        >
          {t('Cut the price')}
        </button>
      </div>
    );
  return (
    <form
      className="fix-expiry stack"
      data-testid={`price-cut-form-${lot.lotId}`}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        const r = await act.run(() =>
          put(`/market/products/${lot.product.id}/sale`, { salePrice: price, until: cut.until }),
        );
        if (r !== undefined) {
          setOpen(false);
          onDone();
        }
      }}
    >
      <label className="small muted">
        {t('Sale price')}
        <input
          inputMode="numeric"
          value={text}
          aria-label={t('Sale price')}
          data-testid={`price-cut-price-${lot.lotId}`}
          onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      {valid ? (
        <span className="small">
          {won(lot.price)} → <b>{won(price)}</b>
        </span>
      ) : (
        <span className="small muted">
          {t('Enter a price below {price}.', { price: won(lot.price) })}
        </span>
      )}
      {cut.belowCost && valid && price <= cut.salePrice ? (
        <span className="small pill warn" style={{ justifySelf: 'start' }}>
          {t('Less than you paid for it')}
        </span>
      ) : null}
      <span className="small muted">
        {t('Every {product} sells at this price until {date}, not only this batch.', {
          product: lot.product.name,
          date: shortDate(cut.until),
        })}
      </span>
      <div className="row">
        <button disabled={act.busy || !valid} data-testid={`price-cut-save-${lot.lotId}`}>
          {t('Put on sale')}
        </button>
        <button type="button" className="ghost" disabled={act.busy} onClick={() => setOpen(false)}>
          {t('Cancel')}
        </button>
      </div>
      <ErrorNote error={act.error} />
    </form>
  );
}

/**
 * Lots inside the organization's window, soonest first, and lots already expired.
 * Write off is prefilled with the lot's quantity, editable, and confirmed before it saves.
 * It takes that lot only.
 */
export function NearExpiryList({
  state,
  onHand,
  onDone,
}: {
  state: {
    data: NearExpiryListData | null;
    error: string | null;
    loading: boolean;
    reload: () => void;
  };
  onHand: (productId: string) => number | undefined;
  onDone: () => void;
}) {
  const act = useAction();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState<{ lot: NearLot; take: number } | null>(null);

  const valueOf = (l: NearLot) => qty[l.lotId] ?? String(l.quantity);
  const parsed = (l: NearLot) => {
    const n = Number(valueOf(l));
    return Number.isInteger(n) && n >= 1 && n <= l.quantity ? n : null;
  };

  async function writeOff() {
    if (!ask) return;
    const { lot, take } = ask;
    const ok = await act.run(() =>
      post('/market/stock/out', {
        kind: 'waste',
        reason: lot.expired ? t('Expired') : t('Near expiry'),
        lines: [{ productId: lot.product.id, quantity: take, lotId: lot.lotId }],
      }),
    );
    if (ok !== undefined) {
      setAsk(null);
      setQty((q) => {
        const next = { ...q };
        delete next[lot.lotId];
        return next;
      });
      onDone();
    }
  }

  const left = ask === null ? 0 : (onHand(ask.lot.product.id) ?? ask.lot.quantity) - ask.take;

  return (
    <>
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('Nothing expires within {n} days.', {
          n: state.data?.windowDays ?? 7,
        })}
      >
        {(d) => (
          <div className="card" data-testid="near-expiry">
            <p className="muted small" style={{ marginTop: 0 }}>
              {t('Within {n} days', { n: d.windowDays })}
            </p>
            {d.items.map((l) => {
              const take = parsed(l);
              return (
                <div key={l.lotId} className="near-lot" data-testid={`near-lot-${l.lotId}`}>
                  <div className="row between">
                    <b>{l.product.name}</b>
                    <span className={`pill ${l.expired ? 'bad' : l.daysLeft <= 3 ? 'warn' : ''}`}>
                      {daysLeftLabel(l.daysLeft)}
                    </span>
                  </div>
                  <span className="muted small">
                    {batchLine(l.expiresOn, l.expired)}
                    {' · '}
                    {t('{quantity} left · {name}', {
                      quantity: l.quantity,
                      name: l.location.name,
                    })}
                  </span>
                  <div className="row">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={l.quantity}
                      aria-label={t('How many to write off')}
                      data-testid={`write-off-qty-${l.lotId}`}
                      value={valueOf(l)}
                      onChange={(e) => setQty((q) => ({ ...q, [l.lotId]: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="ghost"
                      disabled={act.busy || take === null}
                      data-testid={`write-off-${l.lotId}`}
                      onClick={() => {
                        if (take !== null) setAsk({ lot: l, take });
                      }}
                    >
                      {t('Write off')}
                    </button>
                    <FixExpiry lotId={l.lotId} expiresOn={l.expiresOn} onDone={onDone} />
                  </div>
                  <PriceCut lot={l} onDone={onDone} />
                </div>
              );
            })}
            <ErrorNote error={act.error} />
          </div>
        )}
      </Loaded>
      {ask ? (
        <ConfirmDialog
          title={t('Write off')}
          line={removalLine(t('Write off'), ask.take, left)}
          detail={`${ask.lot.product.name}. ${batchLine(ask.lot.expiresOn, ask.lot.expired)}`}
          confirmLabel={t('Write off')}
          busy={act.busy}
          onConfirm={() => void writeOff()}
          onCancel={() => {
            if (!act.busy) setAsk(null);
          }}
        />
      ) : null}
    </>
  );
}

/** The organization's near-expiry window. Empty saves the default of 7. */
export function NearExpiryDays() {
  const state = useLoad(() => get<{ nearExpiryDays: number | null }>('/market/stock/settings'));
  const [text, setText] = useState<string | null>(null);
  const act = useAction();
  const stored = state.data?.nearExpiryDays;
  const value = text ?? (stored == null ? '' : String(stored));
  return (
    <form
      className="card stack"
      data-testid="near-expiry-days"
      onSubmit={async (e) => {
        e.preventDefault();
        const raw = value.trim();
        const days = raw === '' ? null : Number(raw);
        if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) return;
        const r = await act.run(() =>
          put<{ nearExpiryDays: number | null }>('/market/stock/settings', {
            nearExpiryDays: days,
          }),
        );
        if (r) {
          state.setData(r);
          setText(null);
        }
      }}
    >
      <strong>{t('Near expiry window')}</strong>
      <span className="small muted">
        {t(
          'Lots expiring within this many days, and lots already expired. The daily notice uses the same number. Empty uses 7.',
        )}
      </span>
      <div className="row">
        <input
          inputMode="numeric"
          aria-label={t('Near expiry window')}
          placeholder="7"
          value={value}
          onChange={(e) => setText(e.target.value)}
          style={{ width: 88 }}
        />
        <button className="ghost" disabled={act.busy || state.loading}>
          {t('Save')}
        </button>
      </div>
      <ErrorNote error={act.error ?? state.error} />
    </form>
  );
}
