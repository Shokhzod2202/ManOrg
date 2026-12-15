'use client';

import { useState } from 'react';
import { ConfirmDialog, removalLine } from './confirm-dialog';
import { ErrorNote, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { shortDate } from '../lib/format';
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
                  </div>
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
