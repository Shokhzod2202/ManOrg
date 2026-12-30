'use client';
import { useState } from 'react';
import { PosBadge, type StockStatus } from './pos-badge';
import { ErrorNote } from './ui';
import { post } from '../lib/api';
import { won } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';

interface ReceiveLine {
  id: string;
  /** Null: the store has no product for it, so nothing goes into stock (issue 209). */
  productId?: string | null;
  stockStatus?: StockStatus;
  name: string;
  /** The store's own product name, shown when the supplier's differs (issue 164). */
  productName: string;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  pieces: number;
  unitPrice: number | null;
}

const whole = (v: string) => /^\d+$/.test(v.trim());

/**
 * Decided 2026-12-13 (owner): when the goods from the store's own supplier arrive, the store takes
 * the order into stock. Each line starts at what is coming, in pieces, and can be changed to how
 * many came, with an expiry date. Priced lines go in at their price per piece.
 * Decided 2026-12-30 (owner, issue 209): an item the store has no product for counts as received and
 * owed, and makes no product and no stock.
 */
export function OwnOrderReceive({
  orderId,
  version,
  posName,
  lines,
  onDone,
}: {
  orderId: string;
  version: number;
  posName?: string | null;
  lines: ReceiveLine[];
  onDone: () => void;
}) {
  const [rows, setRows] = useState(() =>
    Object.fromEntries(lines.map((l) => [l.id, { pieces: String(l.pieces), expiresOn: '' }])),
  );
  const act = useAction();
  const valid = lines.every((l) => whole(rows[l.id]!.pieces));
  const total = lines.reduce(
    (n, l) => n + (whole(rows[l.id]!.pieces) ? Number(rows[l.id]!.pieces) : 0),
    0,
  );

  async function save() {
    const ok = await act.run(() =>
      post(
        `/market/custom-supplier-orders/${orderId}/receive`,
        {
          lines: lines.map((l) => {
            const r = rows[l.id]!;
            return {
              id: l.id,
              pieces: Number(r.pieces),
              ...(r.expiresOn ? { expiresOn: r.expiresOn } : {}),
            };
          }),
        },
        { ifMatch: version },
      ),
    );
    if (ok) onDone();
  }

  return (
    <div className="stack no-print" data-testid="own-order-receive">
      <div className="list" style={{ padding: 0 }}>
        {lines.map((l) => {
          const r = rows[l.id]!;
          const set = (k: keyof typeof r, v: string) =>
            setRows({ ...rows, [l.id]: { ...r, [k]: v } });
          return (
            <div key={l.id} className="receive-line" data-testid={`receive-${l.name}`}>
              <div className="row between" style={{ gap: 8, alignItems: 'baseline' }}>
                <span>
                  <b>{l.name}</b>
                  {l.productName && l.productName !== l.name ? (
                    <span className="muted small" style={{ display: 'block' }}>
                      {t('Your name: {name}', { name: l.productName })}
                    </span>
                  ) : null}
                  <PosBadge status={l.stockStatus} posName={posName} />
                </span>
                {l.unitPrice !== null ? (
                  <span className="muted small">
                    {t('{price} a piece', {
                      price: won(Math.round(l.unitPrice / l.unitsPerBox)),
                    })}
                  </span>
                ) : null}
              </div>
              <div className="row" style={{ gap: 10 }}>
                <label style={{ flex: '0 0 110px' }}>
                  {t('Pieces')}
                  <input
                    value={r.pieces}
                    onChange={(e) => set('pieces', e.target.value)}
                    inputMode="numeric"
                  />
                </label>
                {l.productId === null ? (
                  <span className="muted small" style={{ flex: 1, alignSelf: 'end' }}>
                    {t('Counts as received. It isn’t your product, so it adds no stock.')}
                  </span>
                ) : (
                  <label style={{ flex: 1 }}>
                    {t('Expires on')}
                    <input
                      type="date"
                      value={r.expiresOn}
                      onChange={(e) => set('expiresOn', e.target.value)}
                    />
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button type="button" onClick={() => void save()} disabled={act.busy || !valid || !total}>
          {t('Add to stock')}
        </button>
      </div>
    </div>
  );
}
