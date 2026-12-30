'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { get, put } from '../lib/api';
import { won } from '../lib/format';
import { t } from '../lib/i18n';
import { addOwn, type OwnUnit } from '../lib/own-items';
import { draftHref, loadDrafts, truckChanged } from '../lib/truck';
import { useAction, useLoad } from '../lib/use-load';
import { OrderReviewSheet } from './order-review-sheet';
import { ErrorNote, Loaded } from './ui';

interface Line {
  /** The supplier's product, or the item on a Manual supplier's list. */
  productId: string;
  name: string;
  storeProductId: string;
  storeName: string;
  onHand: number;
  need: number;
  /** In boxes when `unit` is box, else in pieces. */
  quantity: number;
  unit: OwnUnit | null;
  /** A connected supplier that sells by the box takes whole boxes of this many. */
  step: number;
  unitsPerBox: number;
  unitPrice: number | null;
  why: 'last' | 'cheapest' | 'only';
}
interface Suggested {
  suppliers: { supplier: { id: string; name: string; manual: boolean }; lines: Line[] }[];
  noSupplier: { productId: string; name: string; need: number }[];
  onTheWay: number;
}

const keyOf = (supplierId: string, l: Line) => `${supplierId}:${l.productId}`;

/**
 * Decided 2026-12-30: everything on To order as orders by supplier. The amounts are a guess the
 * person sees and changes here; only then do they go on the truck, where each order is checked
 * once more and placed. Nothing is sent to a supplier from here.
 */
export function PrepareOrders({
  cover,
  onClose,
  onAdded,
}: {
  cover: number;
  onClose: () => void;
  /** The store's items that went on the truck. */
  onAdded: (productIds: string[]) => void;
}) {
  const state = useLoad(
    () => get<Suggested>(`/market/order-drafts/suggested?cover=${cover}`),
    [cover],
  );
  const [qty, setQty] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Suggested['suppliers'][number]['supplier'][] | null>(null);
  const act = useAction();
  /** Already on the truck, when a later supplier failed: a second try must not add them twice. */
  const saved = useRef(new Set<string>());
  const text = (sid: string, l: Line) =>
    qty[keyOf(sid, l)] ?? String(l.quantity / (l.unit ? 1 : l.step));
  /** What goes on the truck for a line: whole steps, in what the supplier's line counts. */
  const amount = (sid: string, l: Line) =>
    Math.min(100_000, (Number(text(sid, l)) || 0) * (l.unit ? 1 : l.step));
  const chosen = (d: Suggested) =>
    d.suppliers
      .map((s) => ({ ...s, lines: s.lines.filter((l) => amount(s.supplier.id, l) > 0) }))
      .filter((s) => s.lines.length);
  const inBoxes = (l: Line) => l.unit === 'box' || (!l.unit && l.step > 1);

  async function save(d: Suggested) {
    const groups = chosen(d);
    const ok = await act.run(async () => {
      const drafts = (await loadDrafts()).items;
      for (const { supplier, lines } of groups) {
        if (saved.current.has(supplier.id)) continue;
        const had = drafts.find((x) => x.supplier.id === supplier.id)?.lines ?? [];
        const rest = had.filter((h) => !lines.some((l) => l.productId === h.productId));
        const next = lines.map((l) => {
          const was = had.find((h) => h.productId === l.productId);
          const line = {
            productId: l.productId,
            name: was?.name ?? l.name,
            unitPrice: l.unitPrice,
          };
          const add = amount(supplier.id, l);
          if (!l.unit) return { ...line, quantity: (was?.quantity ?? 0) + add };
          // Boxes added to pieces wait on the truck as pieces, at the price of a piece.
          const waiting = was && { quantity: was.quantity, unit: was.unit ?? l.unit };
          const sum = addOwn(waiting, { quantity: add, unit: l.unit }, l.unitsPerBox);
          return { ...line, ...sum, unitPrice: sum.unit === l.unit ? l.unitPrice : was!.unitPrice };
        });
        await put(`/market/order-drafts/${supplier.id}`, { lines: [...rest, ...next] });
        saved.current.add(supplier.id);
      }
      return true;
    });
    truckChanged();
    if (!ok) return;
    onAdded(groups.flatMap((g) => g.lines.map((l) => l.storeProductId)));
    setDone(groups.map((g) => g.supplier));
  }

  const d = state.data;
  const groups = d ? chosen(d) : [];
  const total = groups.reduce(
    (n, g) => n + g.lines.reduce((m, l) => m + (l.unitPrice ?? 0) * amount(g.supplier.id, l), 0),
    0,
  );
  return (
    <OrderReviewSheet
      label={t('Prepare the orders')}
      onClose={onClose}
      head={
        <div className="row between">
          <h2 style={{ margin: 0 }}>{done ? t('On the truck') : t('Prepare the orders')}</h2>
          <button type="button" className="ghost" onClick={onClose} aria-label={t('Close')}>
            ✕
          </button>
        </div>
      }
      foot={
        done ? (
          <button type="button" onClick={onClose}>
            {t('Done')}
          </button>
        ) : (
          <>
            <div className="row between">
              <b>{t('Total')}</b>
              <b>{won(total)}</b>
            </div>
            <ErrorNote error={act.error} />
            <button
              type="button"
              disabled={act.busy || !groups.length}
              data-testid="prepare-save"
              onClick={() => d && void save(d)}
            >
              {t('Put on the truck')}
            </button>
          </>
        )
      }
    >
      {done ? (
        <div className="stack" data-testid="prepare-done">
          <p className="muted" style={{ margin: 0 }}>
            {t('Nothing is ordered yet. Open each order, check it and place it.')}
          </p>
          <div className="list">
            {done.map((s) => (
              <Link
                key={s.id}
                href={draftHref({ supplier: s }, true)}
                className="list-row"
                data-testid="prepare-open"
              >
                <b className="grow">{s.name}</b>
                <span aria-hidden>›</span>
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <Loaded state={state}>
          {(x) => (
            <div className="stack">
              {x.suppliers.length ? (
                <p className="muted small" style={{ margin: 0 }}>
                  {t(
                    'Suggested from what is running out. Change any amount, or ✕ to leave it out.',
                  )}
                </p>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  {t('Nothing to prepare: no supplier of yours sells what is left to order.')}
                </p>
              )}
              {x.suppliers.map(({ supplier, lines }) => (
                <section key={supplier.id} className="stack" data-testid="prepare-supplier">
                  <b>{supplier.name}</b>
                  {lines.map((l) => {
                    const out = amount(supplier.id, l) === 0;
                    return (
                      <div
                        key={l.productId}
                        className={`prepare-line${out ? ' out' : ''}`}
                        data-testid="prepare-line"
                      >
                        <span className="grow">
                          <b>{l.storeName}</b>
                          <span className="muted small">
                            {[
                              l.onHand > 0 ? t('{n} left', { n: l.onHand }) : t('none left'),
                              l.why === 'last'
                                ? t('ordered here last')
                                : l.why === 'cheapest'
                                  ? t('cheapest')
                                  : null,
                              l.unitPrice === null
                                ? null
                                : won(l.unitPrice * (l.unit ? 1 : l.step)),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                        <label>
                          <input
                            inputMode="numeric"
                            value={text(supplier.id, l)}
                            aria-label={t('Amount of {name}', { name: l.storeName })}
                            onChange={(e) =>
                              setQty((q) => ({
                                ...q,
                                [keyOf(supplier.id, l)]: e.target.value
                                  .replace(/\D/g, '')
                                  .slice(0, 5),
                              }))
                            }
                          />
                          <span className="muted small">{inBoxes(l) ? t('boxes') : t('pcs')}</span>
                        </label>
                        <button
                          type="button"
                          className="ghost"
                          aria-label={t('Leave out {name}', { name: l.storeName })}
                          disabled={out}
                          onClick={() => setQty((q) => ({ ...q, [keyOf(supplier.id, l)]: '0' }))}
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })}
                </section>
              ))}
              {x.onTheWay ? (
                <p className="muted small" style={{ margin: 0 }} data-testid="prepare-coming">
                  {t('{n} more are already on the way or on your truck.', { n: x.onTheWay })}
                </p>
              ) : null}
              {x.noSupplier.length ? (
                <p className="muted small" style={{ margin: 0 }} data-testid="prepare-none">
                  {t('No supplier of yours sells: {items}', {
                    items: x.noSupplier.map((i) => i.name).join(', '),
                  })}
                </p>
              ) : null}
            </div>
          )}
        </Loaded>
      )}
    </OrderReviewSheet>
  );
}
