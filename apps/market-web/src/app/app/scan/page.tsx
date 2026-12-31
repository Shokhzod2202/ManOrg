'use client';
import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { isPass, type PassCheck, PassResult } from '../../../components/pass-check';
import { DateField } from '../../../components/date-field';
import {
  NeedsCountBadge,
  SCAN_MOVES,
  ScanConfirm,
  ScanHistory,
  ScanMoves,
  type ScanLot,
  type ScanMove,
} from '../../../components/scan-stock';
import { ScanOrderSheet } from '../../../components/scan-order';
import { Scanner } from '../../../components/scanner';
import { ErrorNote, HalalPill } from '../../../components/ui';
import { ApiError, get, post } from '../../../lib/api';
import { won } from '../../../lib/format';
import { scanConfirmCopy } from '../../../lib/scan-confirm';
import { parseScaleBarcode, type ScaleLabel } from '../../../lib/scale-barcode';
import { UNSURE_MS } from '../../../lib/barcode';
import { runsStore, useSession } from '../../../lib/session';
import { useAction } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Hit {
  unitsPerScan: number;
  needsCount?: boolean;
  /** A scale label (decided 2026-12-09): one pack at the printed price. */
  scale?: ScaleLabel | null;
  product: { id: string; name: string; productCode: string | null; halalStatus: string };
}
interface StockRow {
  productId: string;
  onHand: number;
  needsCount?: boolean;
  lots: ScanLot[];
}

/**
 * The middle tab (decided 2026-12-06, store plan): read a barcode, then offer what fits the item.
 * Everyone may move stock in or out; corrections stay with admins on the Stock page.
 */
export default function Scan() {
  const { org } = useSession();
  const [hit, setHit] = useState<Hit | null>(null);
  const [stock, setStock] = useState<StockRow | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  /**
   * Decided 2026-12-19 (owner: a pack read backwards as 9150491941670): a code with no item waits
   * UNSURE_MS while the camera keeps reading; the real code, if it comes, replaces it.
   */
  const [checking, setChecking] = useState(false);
  const unsureTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastScan = useRef(0);
  useEffect(() => () => void (unsureTimer.current && clearTimeout(unsureTimer.current)), []);
  const [mode, setMode] = useState<ScanMove | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [expiresOn, setExpiresOn] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [pass, setPass] = useState<PassCheck | null>(null);
  const [passError, setPassError] = useState<string | null>(null);
  const [ordering, setOrdering] = useState(false);
  /** Decided 2026-12-30 (owner, issue 209): not a product, but on a Manual supplier's list. */
  const [listed, setListed] = useState<{ code: string; name: string } | null>(null);
  // Decided 2026-12-17 (owner): a store admin orders the item from a supplier here (orders.place).
  const canOrder = runsStore(org) && org?.organization.type === 'contractor';
  const act = useAction();
  const unknownScale = unknown ? parseScaleBarcode(unknown) : null;
  const result = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // A read item comes into view above the tab bar; the camera keeps running for the next one.
  useEffect(() => {
    if (hit || unknown) result.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [hit, unknown]);

  // The count or stock-in form opens under the actions. Bring its end above the tab bar.
  useEffect(() => {
    if (mode) formRef.current?.scrollIntoView({ block: 'end' });
  }, [mode]);

  const loadStock = useCallback(async (h: Hit) => {
    const list = await get<{ items: StockRow[] }>(
      `/market/stock?q=${encodeURIComponent(h.product.name)}`,
    );
    setStock(list.items.find((r) => r.productId === h.product.id) ?? null);
  }, []);

  const onCode = useCallback(
    async (code: string) => {
      const mine = ++lastScan.current;
      if (unsureTimer.current) clearTimeout(unsureTimer.current);
      setChecking(false);
      setHit(null);
      setStock(null);
      setUnknown(null);
      setListed(null);
      setMode(null);
      setConfirming(false);
      setDone(null);
      setPassError(null);
      setOrdering(false);
      // Decided 2026-12-09 (PASS-4): a client's purchase pass is checked, not looked up.
      if (isPass(code)) {
        try {
          setPass(await post<PassCheck>('/checkout/passes/check', { code }));
        } catch (e) {
          setPassError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
        }
        return;
      }
      try {
        const h = await get<Hit>(`/market/barcodes/${encodeURIComponent(code)}`);
        if (mine !== lastScan.current) return;
        setHit(h);
        setQuantity(String(h.unitsPerScan));
        await loadStock(h);
      } catch (e) {
        if (mine !== lastScan.current) return;
        if (e instanceof ApiError && e.status === 404) {
          // A weighed item's label is never a misread of another item: show it at once.
          if (parseScaleBarcode(code)) {
            setUnknown(code);
            return;
          }
          setChecking(true);
          unsureTimer.current = setTimeout(() => {
            if (mine !== lastScan.current) return;
            setChecking(false);
            setUnknown(code);
          }, UNSURE_MS);
          if (canOrder)
            get<{ name: string }>(`/market/barcodes/${encodeURIComponent(code)}/offers`).then(
              (r) => {
                if (mine !== lastScan.current) return;
                clearTimeout(unsureTimer.current ?? undefined);
                setChecking(false);
                setUnknown(code);
                setListed({ code, name: r.name });
              },
              () => undefined,
            );
        } else setUnknown(null);
      }
    },
    [loadStock, canOrder],
  );

  const closeConfirm = useCallback(() => setConfirming(false), []);
  const closeOrder = useCallback(() => setOrdering(false), []);

  function askConfirm(e: FormEvent) {
    e.preventDefault();
    if (!hit || !mode) return;
    const q = Number(quantity);
    if (!Number.isFinite(q)) return;
    if (mode === 'count' ? q < 0 || !Number.isInteger(q) : q <= 0) return;
    act.setError(null);
    setConfirming(true);
  }

  async function commit() {
    if (!hit || !mode || act.busy) return;
    const q = Number(quantity);
    let waiting = false;
    const ok = await act.run(async () => {
      if (mode === 'count') {
        // An empty date is the whole shelf at this location. A filled date is that one lot.
        const res = await post<{ status: string }>('/market/stock/count', {
          lines: [
            {
              productId: hit.product.id,
              counted: q,
              ...(expiresOn ? { expiresOn } : {}),
            },
          ],
        });
        waiting = res.status === 'pending';
        return res;
      }
      if (mode === 'receive') {
        return post('/market/stock/receive', {
          lines: [{ productId: hit.product.id, quantity: q, expiresOn: expiresOn || undefined }],
        });
      }
      return post('/market/stock/out', {
        kind: mode,
        lines: [
          {
            productId: hit.product.id,
            quantity: q,
            // Sold from a scale label: the price printed on the pack.
            ...(mode === 'sale' && hit.scale ? { unitPrice: hit.scale.price } : {}),
          },
        ],
      });
    });
    if (ok) {
      const label = SCAN_MOVES.find((m) => m[0] === mode)?.[1] ?? 'Log Count';
      setDone(
        waiting
          ? t('Log Count: {q} × {name}. Waiting for an admin.', {
              q,
              name: hit.product.name,
            })
          : t('{n}: {q} × {name}. Saved.', {
              n: t(label),
              q,
              name: hit.product.name,
            }),
      );
      setConfirming(false);
      setMode(null);
      setExpiresOn('');
      await loadStock(hit);
    }
  }

  const confirmCopy =
    hit && mode && confirming
      ? scanConfirmCopy({
          mode,
          quantity: Number(quantity),
          expiresOn,
          onHand: stock?.onHand ?? 0,
          lots: stock?.lots ?? [],
        })
      : null;
  const confirmTitle = SCAN_MOVES.find((m) => m[0] === mode)?.[1] ?? 'Log Count';

  return (
    <div className="stack">
      <div className="page-head">
        <h1>{t('Scan')}</h1>
      </div>
      <div className="card scan-card">
        <Scanner live onCode={(c) => void onCode(c)} />
      </div>
      {checking ? (
        <div className="notice small" role="status" data-testid="scan-checking">
          {t('Hold still, reading again…')}
        </div>
      ) : null}
      {done ? <div className="notice">{done}</div> : null}
      {pass ? <PassResult result={pass} onClose={() => setPass(null)} /> : null}
      <ErrorNote error={passError} />
      {unknown ? (
        <div className="card stack scan-result" ref={result}>
          {unknownScale ? (
            <>
              <b>
                {t('Scale label: item {code} · {price}.', {
                  code: unknownScale.itemCode,
                  price: won(unknownScale.price),
                })}
              </b>
              <span className="muted">
                {t('No item has item code {code} yet. Save {code} as its barcode, as on the POS.', {
                  code: unknownScale.itemCode,
                })}
              </span>
            </>
          ) : (
            <>
              <b>{t('No item has barcode {unknown}.', { unknown })}</b>
              {/* Decided 2026-12-19: a blurry read can give a wrong number; check before adding. */}
              <span className="muted small" data-testid="check-digits">
                {t('Check that it matches the digits printed under the bars. If not, scan again.')}
              </span>
            </>
          )}
          {listed ? (
            <div className="stack" style={{ gap: 6 }} data-testid="scan-listed">
              <span>{t('On a supplier’s list: {name}', { name: listed.name })}</span>
              <button type="button" onClick={() => setOrdering(true)}>
                {t('Order')}
              </button>
            </div>
          ) : null}
          {runsStore(org) ? (
            <Link
              className="btn ghost"
              href={`/app/products?barcode=${encodeURIComponent(unknownScale?.itemCode ?? unknown)}`}
              data-testid="add-scanned"
            >
              {t('Add it as a new item')}
            </Link>
          ) : (
            <span className="muted">{t('Ask an admin to add it.')}</span>
          )}
        </div>
      ) : null}
      {hit ? (
        <div className="card stack scan-result" data-testid="scan-result" ref={result}>
          <div className="row between">
            <div>
              <h2 style={{ margin: 0 }}>{hit.product.name}</h2>
              <span className="muted small">
                {hit.product.productCode
                  ? t('{productCode} ·', { productCode: hit.product.productCode }) + ' '
                  : ''}
                {stock ? t('{onHand} on hand', { onHand: stock.onHand }) : t(t('Not in stock yet'))}
              </span>
            </div>
            <span className="row" style={{ gap: 8 }}>
              {(stock?.needsCount ?? hit.needsCount) ? <NeedsCountBadge /> : null}
              <HalalPill status={hit.product.halalStatus} />
            </span>
          </div>
          {hit.scale ? (
            <div className="notice" data-testid="scale-price">
              {t('Scale label · this pack {price}', { price: won(hit.scale.price) })}
            </div>
          ) : null}
          <ScanMoves
            mode={mode}
            onMode={(next) => {
              setMode(next);
              setConfirming(false);
            }}
          />
          {canOrder ? (
            <button
              type="button"
              className="ghost scan-order-open"
              onClick={() => setOrdering(true)}
              data-testid="scan-order-open"
            >
              {t('Order')}
            </button>
          ) : null}
          {mode ? (
            <form
              className="form scan-count-form"
              data-testid="scan-move-form"
              onSubmit={askConfirm}
              ref={formRef}
            >
              <label>
                {mode === 'count' ? t('Counted') : t('Quantity')}
                <input
                  type="number"
                  min={mode === 'count' ? 0 : 1}
                  step={mode === 'count' ? 1 : 'any'}
                  inputMode={mode === 'count' ? 'numeric' : 'decimal'}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </label>
              {mode === 'receive' || mode === 'count' ? (
                <label>
                  {t('Expiry date (optional)')}
                  <DateField
                    label={t('Expiry date (optional)')}
                    value={expiresOn}
                    onChange={setExpiresOn}
                  />
                </label>
              ) : null}
              {mode === 'count' && !expiresOn ? (
                <span className="muted small" data-testid="scan-no-expiry">
                  {t('Sets the total on hand, every batch.')}
                </span>
              ) : null}
              <button disabled={act.busy}>{t('Save')}</button>
              <ErrorNote error={confirming ? null : act.error} />
            </form>
          ) : null}
          {stock ? <ScanHistory lots={stock.lots} /> : null}
        </div>
      ) : null}
      {hit && ordering ? (
        <ScanOrderSheet
          productId={hit.product.id}
          productName={hit.product.name}
          onClose={closeOrder}
        />
      ) : null}
      {listed && ordering ? (
        <ScanOrderSheet code={listed.code} productName={listed.name} onClose={closeOrder} />
      ) : null}
      {confirmCopy ? (
        <ScanConfirm
          title={t(confirmTitle)}
          message={t(confirmCopy.key, confirmCopy.vars)}
          busy={act.busy}
          error={act.error}
          onConfirm={() => void commit()}
          onCancel={closeConfirm}
        />
      ) : null}
    </div>
  );
}
