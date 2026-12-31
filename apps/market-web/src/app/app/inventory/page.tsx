'use client';
import Link from 'next/link';
import {
  type FormEvent,
  Fragment,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AiPrompt } from '../../../components/ai-prompt';
import {
  NearExpiryDays,
  FixExpiry,
  NearExpiryList,
  type NearExpiryListData,
} from '../../../components/near-expiry';
import { STOCK_PROMPT } from '../../../lib/ai-prompts';
import { Icon } from '../../../components/icons';
import { PrepareOrders } from '../../../components/prepare-orders';
import { ScanOrderSheet } from '../../../components/scan-order';
import { ItemPictures, StockLine, StockLineHead } from '../../../components/stock-line';
import { Scanner } from '../../../components/scanner';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { ApiError, get, post, put } from '../../../lib/api';
import { shortDate } from '../../../lib/format';
import { runsStore, useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { scaleItemBarcodes } from '../../../lib/scale-barcode';
import { mark, t } from '../../../lib/i18n';
import { matchesSearch } from '../../../lib/search';
import { useHabit } from '../../../lib/habits';
import {
  paceLine,
  showsInList,
  StockOverview,
  type StatusItem,
  type StockFilter,
  type StockStatus,
  ToOrder,
} from '../../../components/stock-status';

const COVER_PICKS = ['7', '14', '28'] as const;

interface StockRow {
  productId: string;
  name: string;
  productCode: string | null;
  categoryId?: string | null;
  barcodes?: string[];
  onHand: number;
  /** Decided 2026-12-29 (owner): the store no longer sells it. */
  sellingStopped?: boolean;
  needsCount?: boolean;
  nearestExpiry: string | null;
  expired: boolean;
  lots: {
    id: string;
    quantity: number;
    expiresOn: string | null;
    lotCode: string | null;
    location: { name: string };
  }[];
}
interface Unregistered {
  posName: string | null;
  items: unknown[];
}
interface Movement {
  id: string;
  kind: string;
  quantity: number;
  reason: string | null;
  createdAt: string;
}
interface CountRow {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  note: string | null;
  submittedBy: { name: string | null };
  submittedAt: string;
  reviewNote: string | null;
  lines: {
    productId: string;
    productName: string | null;
    counted: number;
    system: number;
    difference: number;
  }[];
}
type Mode = 'receive' | 'sale' | 'waste';

function Move({ stock, onDone }: { stock: StockRow[]; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('receive');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [expiresOn, setExpiresOn] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const act = useAction();

  const onCode = useCallback(async (code: string) => {
    setNote(null);
    try {
      const hit = await get<{ unitsPerScan: number; product: { id: string; name: string } }>(
        `/market/barcodes/${encodeURIComponent(code)}`,
      );
      setProductId(hit.product.id);
      setQuantity(String(hit.unitsPerScan));
      setNote(t('Found {name}.', { name: hit.product.name }));
    } catch (e) {
      setNote(
        e instanceof ApiError && e.status === 404
          ? t('No product has barcode {code}. Add it under products.', { code })
          : t('Could not look it up.'),
      );
    }
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = Number(quantity);
    const ok = await act.run(() =>
      mode === 'receive'
        ? post('/market/stock/receive', {
            lines: [{ productId, quantity: q, expiresOn: expiresOn || undefined }],
          })
        : post('/market/stock/out', {
            kind: mode,
            reason: reason || undefined,
            lines: [{ productId, quantity: q }],
          }),
    );
    if (ok) {
      setQuantity('1');
      setExpiresOn('');
      setReason('');
      setNote('Saved.');
      onDone();
    }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <div className="choice" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {(
          [
            ['receive', t('Stock in'), t('Goods arrived')],
            ['sale', t('Sold'), t('Taken off the shelf')],
            ['waste', t('Thrown away'), t('Expired or damaged')],
          ] as const
        ).map(([m, label, sub]) => (
          <button
            key={m}
            type="button"
            className={mode === m ? 'on' : ''}
            onClick={() => setMode(m)}
          >
            {label}
            <span>{sub}</span>
          </button>
        ))}
      </div>
      <Scanner onCode={(c) => void onCode(c)} />
      {note ? <span className="small muted">{note}</span> : null}
      <div className="row">
        <label style={{ flex: 3 }}>
          {t('Product')}
          <select value={productId} onChange={(e) => setProductId(e.target.value)} required>
            <option value="">{t('Choose…')}</option>
            {stock.map((p) => (
              <option key={p.productId} value={p.productId}>
                {t('{name} ({onHand} on hand)', { name: p.name, onHand: p.onHand })}
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1 }}>
          {t('Quantity')}
          <input
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            inputMode="numeric"
            required
          />
        </label>
        {mode === 'receive' ? (
          <label style={{ flex: 1.5 }}>
            {t('Expires on')}
            <input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          </label>
        ) : (
          <label style={{ flex: 2 }}>
            {t('Note')}
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy || !productId}>{t('Save')}</button>
        <span className="muted small">
          {t('Sales and waste take the soonest-expiring stock first.')}
        </span>
      </div>
    </form>
  );
}

function AlertDays() {
  const state = useLoad(() => get<{ expiryAlertDays: number[] }>('/market/stock/settings'));
  const [text, setText] = useState<string | null>(null);
  const act = useAction();
  const value = text ?? state.data?.expiryAlertDays.join(', ') ?? '';
  return (
    <form
      className="row"
      onSubmit={async (e) => {
        e.preventDefault();
        const days = value
          .split(',')
          .map((x) => Number(x.trim()))
          .filter((n) => Number.isInteger(n) && n >= 0);
        const r = await act.run(() =>
          put<{ expiryAlertDays: number[] }>('/market/stock/settings', { expiryAlertDays: days }),
        );
        if (r) {
          state.setData(r);
          setText(null);
        }
      }}
    >
      <span className="small">{t('Alert admins this many days before expiry:')}</span>
      <input value={value} onChange={(e) => setText(e.target.value)} style={{ width: 120 }} />
      <button className="ghost" disabled={act.busy}>
        {t('Save')}
      </button>
      <ErrorNote error={act.error} />
    </form>
  );
}

/**
 * Decided 2026-12-30 (owner, issue 209): the POS the store's products come from. With one, what
 * suppliers send that it has not got is flagged, and a delivery makes no new products.
 */
function PosName({ onSaved }: { onSaved: () => void }) {
  const state = useLoad(() => get<{ posName: string | null }>('/market/stock/settings'));
  const [text, setText] = useState<string | null>(null);
  const act = useAction();
  return (
    <form
      className="row"
      data-testid="pos-name"
      onSubmit={async (e) => {
        e.preventDefault();
        const posName = (text ?? state.data?.posName ?? '').trim() || null;
        const r = await act.run(() =>
          put<{ posName: string | null }>('/market/stock/settings', { posName }),
        );
        if (r) {
          state.setData(r);
          setText(null);
          onSaved();
        }
      }}
    >
      <label className="small" htmlFor="pos-name-input">
        {t('The POS your products come from:')}
      </label>
      <input
        id="pos-name-input"
        value={text ?? state.data?.posName ?? ''}
        placeholder={t('e.g. UP Solution')}
        disabled={!state.data}
        maxLength={40}
        onChange={(e) => setText(e.target.value)}
        style={{ width: 150 }}
      />
      <button className="ghost" disabled={act.busy || !state.data}>
        {t('Save')}
      </button>
      <span className="muted small">
        {t('What suppliers send that it hasn’t got is then marked, on orders and deliveries.')}
      </span>
      <ErrorNote error={act.error} />
    </form>
  );
}

const KIND: Record<string, string> = {
  receive: mark('Stock in'),
  sale: mark('Sold'),
  delivery_out: mark('Delivered'),
  adjust: mark('Correction'),
  waste: mark('Thrown away'),
  count: mark('Count'),
  transfer_in: mark('Moved in'),
  transfer_out: mark('Moved out'),
};

/** One item: its lots by expiry, recent movements and, for admins, a correction with a reason. */
function ItemDetail({ p, admin, onDone }: { p: StockRow; admin: boolean; onDone: () => void }) {
  const moves = useLoad(
    () => get<{ items: Movement[] }>(`/market/stock/movements?product_id=${p.productId}&limit=10`),
    [p.productId],
  );
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const act = useAction();
  return (
    <div className="stack" data-testid="item-detail" style={{ padding: '4px 0 14px' }}>
      <ItemPictures productId={p.productId} />
      <div className="small">
        {p.lots.filter((l) => l.quantity !== 0).length ? (
          p.lots
            .filter((l) => l.quantity !== 0)
            .map((l) => (
              <div key={l.id} className="item-lot" data-testid={`item-lot-${l.id}`}>
                <div className="row between">
                  <span>
                    {l.location.name}
                    {l.lotCode ? ` · lot ${l.lotCode}` : ''}
                  </span>
                  <span>
                    <b>{l.quantity}</b>
                    {l.expiresOn
                      ? ' ' + t('until {expiresOn}', { expiresOn: shortDate(l.expiresOn) })
                      : ''}
                  </span>
                </div>
                <FixExpiry lotId={l.id} expiresOn={l.expiresOn} onDone={onDone} />
              </div>
            ))
        ) : (
          <span className="muted">{t('No stock.')}</span>
        )}
      </div>
      <h3 style={{ margin: 0 }}>{t('Recent changes')}</h3>
      <Loaded state={moves} isEmpty={(d) => !d.items.length} empty={t('No changes yet.')}>
        {(d) => (
          <div className="small">
            {d.items.map((m) => (
              <div key={m.id} className="row between">
                <span>
                  {t(KIND[m.kind] ?? m.kind)}
                  <span className="muted">
                    {' · '}
                    {shortDate(m.createdAt)}
                    {m.reason ? ` · ${m.reason}` : ''}
                  </span>
                </span>
                <b>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</b>
              </div>
            ))}
          </div>
        )}
      </Loaded>
      {admin ? (
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await act.run(() =>
              post('/market/stock/adjust', {
                productId: p.productId,
                quantity: Number(qty),
                reason: reason.trim(),
              }),
            );
            if (r !== undefined) {
              setQty('');
              setReason('');
              onDone();
              void moves.reload();
            }
          }}
        >
          <input
            aria-label={t('Correction, plus or minus')}
            placeholder="+/−"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            style={{ width: 80 }}
            required
          />
          <input
            aria-label={t('Reason')}
            placeholder={t('Reason, e.g. damaged')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{ flex: 1 }}
            required
          />
          <button className="ghost" disabled={act.busy || !Number(qty) || !reason.trim()}>
            {t('Correct')}
          </button>
        </form>
      ) : null}
      <ErrorNote error={act.error} />
    </div>
  );
}

/** The organization's near-expiry window, including lots already expired. */
function useNearExpiry() {
  return useLoad(() => get<NearExpiryListData>('/market/stock/expiring'));
}

type CountShow = 'all' | 'todo' | 'counted' | 'diff';
/** Decided 2026-12-20 (owner): how a counted shortfall is booked. Left out, it is a count fix. */
type Settle = 'waste' | 'sale';

/**
 * Count (store plan): type what is on the shelf; differences show before saving. An employee's
 * count waits for an admin; an admin's applies at once. Decided 2026-12-09 (owner): search by
 * name, code or barcode with a scan button, show all / not counted / counted / differences, and
 * pick a category. Hidden rows keep their numbers and are still saved.
 *
 * Decided 2026-12-20 (owner): a counted row can take an expiry date (the whole counted amount has
 * that date; other batches go to 0). When the count is lower than the app, the row offers Write off
 * (a loss) and Sold (income at the shelf price) for the missing units; they are recorded first, then
 * the count. Left alone, the count only corrects stock.
 */
function Count({
  stock,
  admin,
  onDone,
}: {
  stock: StockRow[];
  admin: boolean;
  onDone: () => void;
}) {
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [dates, setDates] = useState<Record<string, string>>({});
  const [settle, setSettle] = useState<Record<string, Settle | undefined>>({});
  const [where, setWhere] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<CountShow>('all');
  const [cat, setCat] = useState('');
  const [scanNote, setScanNote] = useState<string | null>(null);
  const cats = useLoad(() =>
    get<{ items: { id: string; name: string }[] }>('/market/product-categories').catch(() => ({
      items: [],
    })),
  );
  const act = useAction();
  const typed = stock.filter((p) => (counted[p.productId] ?? '') !== '');
  const diffs = typed.filter((p) => Number(counted[p.productId]) !== p.onHand);

  const isShown = (p: StockRow, s: CountShow) => {
    const v = counted[p.productId] ?? '';
    if (s === 'todo') return v === '';
    if (s === 'counted') return v !== '';
    if (s === 'diff') return v !== '' && Number(v) !== p.onHand;
    return true;
  };
  // Decided 2026-12-10: the forgiving search (lib/search.ts).
  const matches = (p: StockRow) =>
    matchesSearch(q, [p.name, p.productCode]) ||
    (p.barcodes ?? []).includes(q.trim()) ||
    (p.barcodes ?? []).some((b) => scaleItemBarcodes(q).includes(b));
  const inCat = (p: StockRow) => !cat || (cat === 'none' ? !p.categoryId : p.categoryId === cat);
  // Decided 2026-12-29 (owner): what the store stopped selling is counted only when searched for.
  const wanted = (p: StockRow) =>
    !p.sellingStopped || q.trim() !== '' || (counted[p.productId] ?? '') !== '';
  const base = stock.filter((p) => wanted(p) && matches(p) && inCat(p));
  const rows = base.filter((p) => isShown(p, show));
  const usedCats = (cats.data?.items ?? []).filter((c) => stock.some((p) => p.categoryId === c.id));
  const noCat = stock.filter((p) => !p.categoryId).length;

  function onScan(code: string) {
    // A scale label (decided 2026-12-09) is found by its item code.
    const want = [code, ...scaleItemBarcodes(code)];
    const hit = stock.filter((p) => (p.barcodes ?? []).some((b) => want.includes(b)));
    setQ(code);
    setCat('');
    setShow('all');
    if (!hit.length) {
      setScanNote(t('No product has barcode {code}. Add it under products.', { code }));
      return;
    }
    setScanNote(null);
    // The one item scanned: straight into its box to type the count.
    if (hit.length === 1)
      setTimeout(() => {
        const el = document.querySelector<HTMLInputElement>(
          `[data-count-input="${hit[0]!.productId}"]`,
        );
        el?.focus();
        el?.scrollIntoView({ block: 'center' });
      }, 50);
  }

  const missing = (p: StockRow) => p.onHand - Number(counted[p.productId]);
  async function submit() {
    const r = await act.run(async () => {
      // The missing units booked as a write-off or a sale go first, so the count then matches.
      let booked = false;
      for (const kind of ['waste', 'sale'] as const) {
        const lines = typed
          .filter((p) => settle[p.productId] === kind && missing(p) > 0)
          .map((p) => ({ productId: p.productId, quantity: missing(p) }));
        if (!lines.length) continue;
        await post('/market/stock/out', { kind, lines });
        booked = true;
      }
      if (booked) {
        // Never book them twice if the count below fails and is tried again.
        setSettle({});
        onDone();
      }
      return post<{ status: string }>('/market/stock/count', {
        note: where.trim() || undefined,
        lines: typed.map((p) => ({
          productId: p.productId,
          counted: Number(counted[p.productId]),
          ...(dates[p.productId] ? { expiresOn: dates[p.productId] } : {}),
        })),
      });
    });
    if (r) {
      setCounted({});
      setDates({});
      setSettle({});
      setMsg(
        r.status === 'pending'
          ? t('Sent to an admin to approve. Stock changes once they approve.')
          : t('Saved. Stock now matches your count.'),
      );
      onDone();
    }
  }
  const shows: [CountShow, string][] = [
    ['all', t('All')],
    ['todo', t('Not counted')],
    ['counted', t('Counted')],
    ['diff', t('Differences')],
  ];
  return (
    <div className="stack" data-testid="count">
      <div className="order-search">
        <span className="order-search-box">
          <Icon name="search" size={18} />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setScanNote(null);
            }}
            placeholder={t('Search name, code or barcode')}
            aria-label={t('Search what to count')}
            enterKeyHint="search"
            data-testid="count-search"
          />
        </span>
        <Scanner compact onCode={onScan} />
      </div>
      {scanNote ? <div className="notice">{scanNote}</div> : null}
      <div className="chip-scroll" role="group" aria-label={t('Show')} data-testid="count-show">
        {shows.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={`chip-btn${show === k ? ' on' : ''}`}
            aria-pressed={show === k}
            onClick={() => setShow(k)}
          >
            {label} <span className="chip-n">{base.filter((p) => isShown(p, k)).length}</span>
          </button>
        ))}
      </div>
      {usedCats.length ? (
        <div
          className="chip-scroll"
          role="group"
          aria-label={t('Category')}
          data-testid="count-cats"
        >
          <button
            type="button"
            className={`chip-btn${cat === '' ? ' on' : ''}`}
            aria-pressed={cat === ''}
            onClick={() => setCat('')}
          >
            {t('All categories')}
          </button>
          {usedCats.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`chip-btn${cat === c.id ? ' on' : ''}`}
              aria-pressed={cat === c.id}
              onClick={() => setCat(cat === c.id ? '' : c.id)}
            >
              {c.name}
            </button>
          ))}
          {noCat ? (
            <button
              type="button"
              className={`chip-btn${cat === 'none' ? ' on' : ''}`}
              aria-pressed={cat === 'none'}
              onClick={() => setCat(cat === 'none' ? '' : 'none')}
            >
              {t('No category')}
            </button>
          ) : null}
        </div>
      ) : null}
      {rows.length ? (
        <div className="card list">
          {rows.map((p) => {
            const v = counted[p.productId] ?? '';
            const diff = v === '' ? 0 : Number(v) - p.onHand;
            const chosen = settle[p.productId];
            return (
              <div key={p.productId} className="list-row count-row" data-testid={`count-${p.name}`}>
                <span className="grow">
                  <b>{p.name}</b>
                  <span className="muted small">
                    {t('App shows')} {p.onHand}
                    {diff ? (
                      <b style={{ color: 'var(--red)' }}>
                        {' '}
                        {t('· difference')} {diff > 0 ? `+${diff}` : diff}
                      </b>
                    ) : null}
                  </span>
                </span>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={`Counted ${p.name}`}
                  data-count-input={p.productId}
                  value={v}
                  onChange={(e) => setCounted({ ...counted, [p.productId]: e.target.value })}
                  style={{ width: 80, textAlign: 'center' }}
                />
                {v !== '' ? (
                  <div className="count-extra">
                    <label className="count-date">
                      <span className="muted small">{t('Expiry date (optional)')}</span>
                      <input
                        type="date"
                        value={dates[p.productId] ?? ''}
                        onChange={(e) => setDates({ ...dates, [p.productId]: e.target.value })}
                        aria-label={t('Expiry date for {name}', { name: p.name })}
                        data-testid="count-date"
                      />
                    </label>
                    {diff < 0 ? (
                      <div className="count-settle" role="group" aria-label={t('Missing items')}>
                        <span className="muted small">{t('{n} missing:', { n: -diff })}</span>
                        {(
                          [
                            ['waste', t('Write off')],
                            ['sale', t('Sold')],
                          ] as const
                        ).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            className={`chip-btn${chosen === k ? ' on' : ''}`}
                            aria-pressed={chosen === k}
                            data-testid={`count-settle-${k}`}
                            onClick={() =>
                              setSettle({
                                ...settle,
                                [p.productId]: chosen === k ? undefined : k,
                              })
                            }
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {diff < 0 ? (
                      <span className="muted small" data-testid="count-settle-note">
                        {chosen === 'waste'
                          ? t('{n} will be written off as a loss.', { n: -diff })
                          : chosen === 'sale'
                            ? t('{n} will be recorded as sold.', { n: -diff })
                            : t('Not booked: the count only corrects stock.')}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          {show === 'todo' && !q.trim() && !cat
            ? t('Everything is counted.')
            : t('Nothing matches. Clear the search or pick another filter.')}
        </div>
      )}
      <input
        placeholder={t('Where are you counting? e.g. aisle 3')}
        aria-label={t('Where')}
        value={where}
        onChange={(e) => setWhere(e.target.value)}
      />
      {msg ? <div className="notice">{msg}</div> : null}
      <ErrorNote error={act.error} />
      <div className="row between">
        <span className="muted small">
          {typed.length} {t('counted ·')} {diffs.length} {t('difference')}
          {diffs.length === 1 ? '' : 's'}
        </span>
        <button disabled={act.busy || !typed.length} onClick={() => void submit()}>
          {admin ? t('Save count') : t('Send count')}
        </button>
      </div>
    </div>
  );
}

/** Counts waiting for an admin: approve, or reject with a reason so they count again. */
function Approvals({
  state,
  onDone,
}: {
  state: ReturnType<typeof usePending>;
  onDone: () => void;
}) {
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const act = useAction();
  const review = async (id: string, approve: boolean) => {
    const r = await act.run(() =>
      post(
        `/market/stock/counts/${id}/review`,
        approve ? { approve } : { approve, note: reason.trim() },
      ),
    );
    if (r !== undefined) {
      setRejecting(null);
      setReason('');
      onDone();
    }
  };
  return (
    <Loaded state={state} isEmpty={(d) => !d.items.length} empty={t('No counts waiting.')}>
      {(d) => (
        <div className="stack">
          {d.items.map((c) => (
            <section key={c.id} className="card stack" data-testid="pending-count">
              <div className="row between">
                <div>
                  <b>{c.submittedBy.name}</b>
                  <div className="muted small">
                    {shortDate(c.submittedAt)}
                    {c.note ? ` · ${c.note}` : ''}
                  </div>
                </div>
                <span className="pill warn">{t('To approve')}</span>
              </div>
              <div className="small">
                {c.lines.map((l) => (
                  <div key={l.productId} className="row between">
                    <span>{l.productName}</span>
                    <span>
                      {l.system} → <b>{l.counted}</b>{' '}
                      {l.difference ? (
                        <span className={`pill ${l.difference < 0 ? 'bad' : 'warn'}`}>
                          {l.difference > 0 ? `+${l.difference}` : l.difference}
                        </span>
                      ) : (
                        <span className="pill ok">{t('OK')}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
              {rejecting === c.id ? (
                <input
                  aria-label={t('Reason')}
                  placeholder={t('Why? e.g. count aisle 3 again')}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              ) : null}
              <div className="row">
                {rejecting === c.id ? (
                  <button
                    disabled={act.busy || !reason.trim()}
                    onClick={() => void review(c.id, false)}
                  >
                    {t('Reject count')}
                  </button>
                ) : (
                  <>
                    <button className="ghost" onClick={() => setRejecting(c.id)}>
                      {t('Reject')}
                    </button>
                    <button disabled={act.busy} onClick={() => void review(c.id, true)}>
                      {t('Approve')}
                    </button>
                  </>
                )}
              </div>
            </section>
          ))}
          <ErrorNote error={act.error} />
        </div>
      )}
    </Loaded>
  );
}

function usePending(enabled: boolean) {
  return useLoad(
    async () =>
      enabled
        ? get<{ items: CountRow[] }>('/market/stock/counts?status=pending')
        : { items: [] as CountRow[] },
    [enabled],
  );
}

/**
 * One stock line. Drawn again only when its own data or open state changes, so opening one item
 * in a long list does not redraw the rest (decided 2026-12-07, lag on a mid-range phone). Closed
 * lines off screen are skipped by the phone until scrolled to.
 */
const StockItem = memo(function StockItem({
  p,
  open,
  admin,
  onToggle,
  onDone,
  info,
  salesDays,
  filter,
  onOrder,
  ordered,
  onSelling,
}: {
  p: StockRow;
  open: boolean;
  admin: boolean;
  onToggle: (id: string) => void;
  onDone: () => void;
  info?: StatusItem;
  salesDays: number;
  /** The list it is on: what every line there has in common is not repeated on each. */
  filter: StockFilter;
  /** Set on the lists of what to order, for a store admin. */
  onOrder?: (p: { productId: string; name: string }) => void;
  ordered: boolean;
  /** Set for a store admin: stop selling it, or sell it again. */
  onSelling?: (productId: string, selling: boolean) => void;
}) {
  const pace = paceLine(info, salesDays);
  const toOrder = filter === 'low' || filter === 'out' || filter === 'to_order';
  const flags: [string, string, string][] = [];
  if (p.expired) flags.push(['expired', t('Expired'), 'bad']);
  if (info?.state === 'out' && filter !== 'out') flags.push(['out', t('Out'), 'bad']);
  if (info?.state === 'low' && filter !== 'low') flags.push(['low', t('Running out'), 'warn']);
  if (p.needsCount && filter !== 'needs_count')
    flags.push(['needs-count', t('Needs count'), 'warn']);
  const facts = [
    p.productCode && !toOrder ? p.productCode : null,
    // Decided 2026-12-10: the pace says more than "no expiry", so that gives way. On the lists
    // of what to order the pace is what matters; the expiry is in the opened item.
    toOrder && pace
      ? null
      : p.nearestExpiry
        ? t('next expiry {nearestExpiry}', { nearestExpiry: shortDate(p.nearestExpiry) })
        : pace
          ? null
          : t('no expiry'),
    pace,
  ].filter(Boolean);
  return (
    <StockLine
      testId={`stock-${p.name}`}
      name={p.name}
      meta={
        <>
          {flags.map(([key, label, tone]) => (
            <span key={key} className={`stock-flag ${tone}`} data-testid={key}>
              {label}
            </span>
          ))}
          {facts.join(' · ')}
        </>
      }
      number={
        <b data-testid="on-hand" style={p.onHand < 0 ? { color: 'var(--red)' } : undefined}>
          {p.onHand}
        </b>
      }
      open={open}
      onToggle={() => onToggle(p.productId)}
      onOrder={onOrder ? () => onOrder(p) : undefined}
      ordered={ordered}
      stopped={p.sellingStopped}
      onSelling={onSelling ? (on) => onSelling(p.productId, on) : undefined}
    >
      <ItemDetail p={p} admin={admin} onDone={onDone} />
    </StockLine>
  );
});

/**
 * The stock lines. The first ones show at once; a long list's rest is drawn in small pieces in
 * between taps, so the screen answers while it fills in.
 */
function StockList({
  items,
  open,
  admin,
  toggle,
  reload,
  info,
  salesDays,
  filter,
  onOrder,
  ordered,
  onSelling,
}: {
  items: StockRow[];
  open: string | null;
  admin: boolean;
  toggle: (id: string) => void;
  reload: () => void;
  info: Map<string, StatusItem>;
  salesDays: number;
  filter: StockFilter;
  onOrder?: (p: { productId: string; name: string }) => void;
  ordered: ReadonlySet<string>;
  onSelling?: (productId: string, selling: boolean) => void;
}) {
  const first = useMemo(() => items.slice(0, 30), [items]);
  const rows = useDeferredValue(items, first);
  // Decided 2026-12-10: what is on the shelf first; the rest under a line.
  const firstEmpty = rows.findIndex((p) => p.onHand <= 0);
  const empties = rows.filter((p) => p.onHand <= 0).length;
  return (
    <div className="card stock-lines">
      <StockLineHead number={t('On hand')} truck={!!onOrder} selling={!!onSelling} />
      {rows.map((p, i) => (
        <Fragment key={p.productId}>
          {i === firstEmpty && i > 0 ? (
            <div className="list-divider muted small">
              {t('Not in stock ({n})', { n: empties })}
            </div>
          ) : null}
          <StockItem
            p={p}
            open={open === p.productId}
            admin={admin}
            onToggle={toggle}
            onDone={reload}
            info={info.get(p.productId)}
            salesDays={salesDays}
            filter={filter}
            onOrder={onOrder}
            ordered={ordered.has(p.productId)}
            onSelling={onSelling}
          />
        </Fragment>
      ))}
    </div>
  );
}

type View = 'stock' | 'expiring' | 'count' | 'approve';

export default function Inventory() {
  const { org } = useSession();
  const admin = runsStore(org);
  const seller = org?.organization.type === 'distributor';
  const [view, setView] = useState<View>('stock');
  // A notice opens a view directly: /app/inventory?view=expiring (decided 2026-12-11, owner).
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get('view');
    if (v === 'expiring' || v === 'count' || v === 'approve') setView(v);
    // Decided 2026-12-30: the running-out notice opens the To order list.
    if (v === 'to_order') setFilterOnly('to_order');
  }, []);
  const [moving, setMoving] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  /**
   * Decided 2026-12-23 (owner): on Running out and Out of stock each item can go on a truck;
   * decided 2026-12-26 (owner): on To order too. It opens the same sheet as Scan → Order: every
   * supplier that sells it, with the amount the store should order filled in. It goes on that
   * supplier's truck, or into a placed order still due.
   */
  const [ordering, setOrdering] = useState<{ productId: string; name: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const closeOrder = useCallback(() => setOrdering(null), []);
  const [ordered, setOrdered] = useState<ReadonlySet<string>>(new Set());
  // Decided 2026-12-10: every item loads once and the search filters on the phone at once, with
  // the forgiving rules of lib/search.ts (any apostrophe, spaces, word order).
  const stock = useLoad(() => get<{ items: StockRow[] }>('/market/stock'), []);
  const [filter, setFilterOnly] = useState<StockFilter>('all');
  /**
   * Decided 2026-12-29 (owner): Stop selling takes an item out of the stock lists, Sell again
   * brings it back. `selling` is what was tapped and not yet loaded again; `justChanged` keeps
   * those lines in place until another list is opened.
   */
  const [selling, setSelling] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [justChanged, setJustChanged] = useState<ReadonlySet<string>>(new Set());
  const [sellingError, setSellingError] = useState<string | null>(null);
  const setFilter = useCallback((f: StockFilter) => {
    setFilterOnly(f);
    setJustChanged(new Set());
  }, []);
  // Decided 2026-12-10 (owner): smart defaults remember how long this person's orders should last.
  const [coverPick, setCoverPick] = useHabit<'7' | '14' | '28'>('stock.cover', '14', COVER_PICKS);
  const cover = Number(coverPick);
  const setCover = (n: number) => setCoverPick(String(n) as '7' | '14' | '28');
  const status = useLoad(() => get<StockStatus>(`/market/stock/status?cover=${cover}`), [cover]);
  const info = useMemo(
    () => new Map((status.data?.items ?? []).map((i) => [i.productId, i])),
    [status.data],
  );
  const rows = useMemo(
    () =>
      (stock.data?.items ?? []).map((p) =>
        selling.has(p.productId) ? { ...p, sellingStopped: !selling.get(p.productId) } : p,
      ),
    [stock.data, selling],
  );
  const stopped = useMemo(
    () => new Set(rows.filter((p) => p.sellingStopped).map((p) => p.productId)),
    [rows],
  );
  const shown = useMemo(() => {
    const items = rows;
    const code = q.trim();
    const scale = code ? scaleItemBarcodes(code) : [];
    const found = items.filter(
      (p) =>
        showsInList(
          filter,
          {
            stopped: p.sellingStopped === true,
            needsCount: p.needsCount === true,
            justChanged: justChanged.has(p.productId),
            searching: code !== '',
          },
          info.get(p.productId),
        ) &&
        (!code ||
          (p.barcodes ?? []).some((b) => b === code || scale.includes(b)) ||
          matchesSearch(code, [p.name, p.productCode])),
    );
    return [...found.filter((p) => p.onHand > 0), ...found.filter((p) => p.onHand <= 0)];
  }, [rows, q, filter, info, justChanged]);
  const expiring = useNearExpiry();
  const isStore = org?.organization.type === 'contractor';
  const unregistered = useLoad(
    () => (isStore ? get<Unregistered>('/market/stock/unregistered') : Promise.resolve(null)),
    [isStore, org?.organization.id],
  );
  const pending = usePending(admin);
  const { reload: reloadStock } = stock;
  const { reload: reloadExpiring } = expiring;
  const { reload: reloadPending } = pending;
  const { reload: reloadStatus } = status;
  const reload = useCallback(() => {
    void reloadStock();
    void reloadExpiring();
    void reloadPending();
    void reloadStatus();
  }, [reloadStock, reloadExpiring, reloadPending, reloadStatus]);
  const taps = useRef(0);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);
  const changeSelling = useCallback(
    async (id: string, on: boolean) => {
      const tap = ++taps.current;
      clearTimeout(later.current);
      setSellingError(null);
      setSelling((was) => new Map(was).set(id, on));
      setJustChanged((was) => new Set(was).add(id));
      try {
        await put(`/market/products/${id}/selling`, { selling: on });
      } catch (e) {
        setSellingError(e instanceof Error ? e.message : t('Something went wrong. Try again.'));
        setSelling((was) => new Map(was).set(id, !on));
      }
      if (tap !== taps.current) return;
      // The numbers on the tiles follow once, after the last of several quick taps.
      later.current = setTimeout(() => {
        void Promise.all([reloadStock(), reloadStatus()]).then(() => {
          if (tap === taps.current) setSelling(new Map());
        });
      }, 500);
    },
    [reloadStock, reloadStatus],
  );
  const toggle = useCallback((id: string) => setOpen((o) => (o === id ? null : id)), []);
  // Decided 2026-12-22: items, not batches, so the tab and the Expiring tile show one number.
  const nearItems = new Set(expiring.data?.items.map((i) => i.product.id)).size;
  const views: [View, string][] = [
    ['stock', t('Stock')],
    ['expiring', `${t('Near expiry')}${nearItems ? ` (${nearItems})` : ''}`],
    ['count', t('Count')],
    ...(admin
      ? ([
          [
            'approve',
            `${t('To approve')}${pending.data?.items.length ? ` (${pending.data.items.length})` : ''}`,
          ],
        ] as [View, string][])
      : []),
  ];

  const onOrder =
    admin &&
    org?.organization.type === 'contractor' &&
    (filter === 'low' || filter === 'out' || filter === 'to_order')
      ? setOrdering
      : undefined;
  const onSelling = admin && org?.organization.type === 'contractor' ? changeSelling : undefined;
  const detail = (id: string) => {
    const p = stock.data?.items.find((i) => i.productId === id);
    return p ? <ItemDetail p={p} admin={admin} onDone={reload} /> : null;
  };

  return (
    <div className="stack">
      <PageHead
        title={seller ? t('Warehouse') : t('Stock')}
        actions={
          view === 'stock' ? (
            <button onClick={() => setMoving(!moving)}>
              {moving ? t('Close') : t('Stock in or out')}
            </button>
          ) : null
        }
      />
      {view === 'stock' && (
        <AiPrompt
          title={t('Let your AI assistant count in your stock or plan what to order')}
          intro={t(
            'Copy this prompt, then give your assistant your shelf count, or just ask what to order.',
          )}
          prompt={STOCK_PROMPT}
          testId="ai-stock"
        />
      )}
      <div className="seg" role="tablist">
        {views.map(([v, label]) => (
          <button
            key={v}
            role="tab"
            type="button"
            aria-selected={view === v}
            className={view === v ? 'on' : ''}
            onClick={() => {
              setView(v);
              if (v === 'count') setQ('');
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'stock' ? (
        <>
          {moving ? <Move stock={stock.data?.items ?? []} onDone={reload} /> : null}
          <div className="order-search">
            <span className="order-search-box">
              <Icon name="search" size={18} />
              <input
                type="search"
                placeholder={t('Search by name, code or barcode')}
                aria-label={t('Search stock')}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
                data-testid="stock-search"
              />
            </span>
            <Scanner compact onCode={(code) => setQ(code)} />
          </div>
          {/* Decided 2026-12-10: search first; while searching the overview steps aside. */}
          {status.data && !q.trim() ? (
            <StockOverview
              s={status.data}
              filter={filter}
              onFilter={setFilter}
              onCount={() => setView('count')}
              onStockIn={() => setMoving(true)}
            />
          ) : null}
          <div className="row">
            <button
              type="button"
              className={filter === 'needs_count' ? '' : 'ghost'}
              aria-pressed={filter === 'needs_count'}
              data-testid="filter-needs-count"
              onClick={() => setFilter(filter === 'needs_count' ? 'all' : 'needs_count')}
            >
              {t('Needs count')}
              <span className="chip-n">
                {rows.filter((p) => p.needsCount && !p.sellingStopped).length}
              </span>
            </button>
            {stopped.size || filter === 'stopped' ? (
              <button
                type="button"
                className={filter === 'stopped' ? '' : 'ghost'}
                aria-pressed={filter === 'stopped'}
                data-testid="filter-stopped"
                onClick={() => setFilter(filter === 'stopped' ? 'all' : 'stopped')}
              >
                {t('Stopped selling')}
                <span className="chip-n">{stopped.size}</span>
              </button>
            ) : null}
            {/* Decided 2026-12-30 (owner, issue 209): only while there is something to register. */}
            {unregistered.data?.posName && unregistered.data.items.length ? (
              <Link
                className="btn ghost"
                href="/app/inventory/unregistered"
                data-testid="unregistered-open"
              >
                {t('Not in {pos}', { pos: unregistered.data.posName })}
                <span className="chip-n">{unregistered.data.items.length}</span>
              </Link>
            ) : null}
          </div>
          <ErrorNote error={sellingError} />
          {filter === 'stopped' ? (
            <p className="muted small" style={{ margin: 0 }}>
              {t(
                'These are out of your stock lists. Stock one in or count it, and it is sold again.',
              )}
            </p>
          ) : null}
          <div id="stock-results" style={{ scrollMarginBottom: 120 }} />
          {filter === 'to_order' && status.data && !q.trim() ? (
            <ToOrder
              s={status.data}
              items={status.data.items.filter((i) => i.suggest > 0 || justChanged.has(i.productId))}
              cover={cover}
              onCover={setCover}
              open={open}
              onToggle={toggle}
              onOrder={onOrder}
              onPrepare={onOrder ? () => setPreparing(true) : undefined}
              ordered={ordered}
              isStopped={(id) => stopped.has(id)}
              onSelling={onSelling}
              detail={detail}
            />
          ) : (
            <>
              {filter !== 'all' ? (
                <div className="row">
                  <span className="muted small">{t('{n} shown', { n: shown.length })}</span>
                  <button type="button" className="link" onClick={() => setFilter('all')}>
                    {t('Show all')}
                  </button>
                </div>
              ) : null}
              <Loaded
                state={stock}
                isEmpty={(d) => !d.items.length}
                empty={t('No products yet. Add products first, then stock them in.')}
              >
                {() =>
                  shown.length ? (
                    <StockList
                      items={shown}
                      open={open}
                      admin={admin}
                      toggle={toggle}
                      reload={reload}
                      info={info}
                      salesDays={status.data?.salesDays ?? 28}
                      filter={filter}
                      onOrder={onOrder}
                      ordered={ordered}
                      onSelling={onSelling}
                    />
                  ) : (
                    <p className="muted" data-testid="stock-none">
                      {q.trim()
                        ? t('Nothing matches “{q}”. Try fewer letters, or scan the barcode.', {
                            q: q.trim(),
                          })
                        : t('No items here.')}
                    </p>
                  )
                }
              </Loaded>
            </>
          )}
          {preparing ? (
            <PrepareOrders
              cover={cover}
              onClose={() => setPreparing(false)}
              onAdded={(ids) => setOrdered((was) => new Set([...was, ...ids]))}
            />
          ) : null}
          {ordering ? (
            <ScanOrderSheet
              productId={ordering.productId}
              productName={ordering.name}
              suggest={info.get(ordering.productId)?.suggest}
              onAdded={() => setOrdered((was) => new Set(was).add(ordering.productId))}
              onClose={closeOrder}
            />
          ) : null}
          {admin ? <AlertDays /> : null}
          {admin && isStore ? <PosName onSaved={() => void unregistered.reload()} /> : null}
          {/* Decided 2026-12-13 (owner, #53): Auto Stock In is no longer here, after every item;
              it is switched per supplier, and for all suppliers in Organization management. */}
        </>
      ) : null}
      {view === 'expiring' ? (
        <>
          {admin ? <NearExpiryDays /> : null}
          <NearExpiryList
            state={expiring}
            onHand={(id) => stock.data?.items.find((p) => p.productId === id)?.onHand}
            onDone={reload}
          />
        </>
      ) : null}
      {view === 'count' ? (
        <Loaded
          state={stock}
          isEmpty={(d) => !d.items.length}
          empty={t('No products to count yet.')}
        >
          {(d) => <Count stock={d.items} admin={admin} onDone={reload} />}
        </Loaded>
      ) : null}
      {view === 'approve' && admin ? <Approvals state={pending} onDone={reload} /> : null}
    </div>
  );
}
