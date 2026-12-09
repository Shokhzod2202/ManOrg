'use client';
import { type FormEvent, memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Icon } from '../../../components/icons';
import { Scanner } from '../../../components/scanner';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { ApiError, get, post, put } from '../../../lib/api';
import { daysUntil, shortDate } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';
import { parseScaleBarcode } from '../../../lib/scale-barcode';
import { mark, t } from '../../../lib/i18n';

interface StockRow {
  productId: string;
  name: string;
  productCode: string | null;
  categoryId?: string | null;
  barcodes?: string[];
  onHand: number;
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
interface Expiring {
  items: {
    lotId: string;
    product: { id: string; name: string };
    location: { name: string };
    quantity: number;
    expiresOn: string;
    expired: boolean;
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
      <div className="small">
        {p.lots.filter((l) => l.quantity !== 0).length ? (
          p.lots
            .filter((l) => l.quantity !== 0)
            .map((l) => (
              <div key={l.id} className="row between">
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
                    {shortDate(m.createdAt.slice(0, 10))}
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

/** Expiring soon: one tap to throw a lot away (store plan). */
function ExpiringList({
  state,
  onDone,
}: {
  state: ReturnType<typeof useExpiring>;
  onDone: () => void;
}) {
  const act = useAction();
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.items.length}
      empty={t('Nothing expires in the next 14 days.')}
    >
      {(d) => (
        <div className="card list" data-testid="expiring">
          {d.items.map((l) => (
            <div key={l.lotId} className="list-row">
              <span className="grow">
                <b>{l.product.name}</b>
                <span className="muted small">
                  {t('{quantity} left · {name}', { quantity: l.quantity, name: l.location.name })}
                </span>
              </span>
              <span
                className={`pill ${l.expired ? 'bad' : daysUntil(l.expiresOn) <= 3 ? 'warn' : ''}`}
              >
                {l.expired
                  ? t('Expired {expiresOn}', { expiresOn: shortDate(l.expiresOn) })
                  : daysUntil(l.expiresOn) === 0
                    ? t('Today')
                    : daysUntil(l.expiresOn) === 1
                      ? t('Tomorrow')
                      : t('In {expiresOn} days', { expiresOn: daysUntil(l.expiresOn) })}
              </span>
              {l.quantity > 0 ? (
                <button
                  className="ghost"
                  disabled={act.busy}
                  onClick={async () => {
                    const r = await act.run(() =>
                      post('/market/stock/out', {
                        kind: 'waste',
                        reason: l.expired ? t('Expired') : t('Near expiry'),
                        lines: [{ productId: l.product.id, quantity: l.quantity, lotId: l.lotId }],
                      }),
                    );
                    if (r !== undefined) onDone();
                  }}
                >
                  {t('Write off')}
                </button>
              ) : null}
            </div>
          ))}
          <ErrorNote error={act.error} />
        </div>
      )}
    </Loaded>
  );
}

function useExpiring() {
  return useLoad(() => get<Expiring>('/market/stock/expiring?days=14'));
}

type CountShow = 'all' | 'todo' | 'counted' | 'diff';

/**
 * Count (store plan): type what is on the shelf; differences show before saving. An employee's
 * count waits for an admin; an admin's applies at once. Decided 2026-12-09 (owner): search by
 * name, code or barcode with a scan button, show all / not counted / counted / differences, and
 * pick a category. Hidden rows keep their numbers and are still saved.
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
  const needle = q.trim().toLowerCase();
  const matches = (p: StockRow) =>
    !needle ||
    p.name.toLowerCase().includes(needle) ||
    (p.productCode ?? '').toLowerCase().includes(needle) ||
    (p.barcodes ?? []).includes(q.trim()) ||
    (p.barcodes ?? []).includes(parseScaleBarcode(q)?.itemCode ?? '');
  const inCat = (p: StockRow) => !cat || (cat === 'none' ? !p.categoryId : p.categoryId === cat);
  const base = stock.filter((p) => matches(p) && inCat(p));
  const rows = base.filter((p) => isShown(p, show));
  const usedCats = (cats.data?.items ?? []).filter((c) => stock.some((p) => p.categoryId === c.id));
  const noCat = stock.filter((p) => !p.categoryId).length;

  function onScan(code: string) {
    // A scale label (decided 2026-12-09) is found by its scale code.
    const want = [code, parseScaleBarcode(code)?.itemCode].filter(Boolean);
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

  async function submit() {
    const r = await act.run(() =>
      post<{ status: string }>('/market/stock/count', {
        note: where.trim() || undefined,
        lines: typed.map((p) => ({
          productId: p.productId,
          counted: Number(counted[p.productId]),
        })),
      }),
    );
    if (r) {
      setCounted({});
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
            return (
              <div key={p.productId} className="list-row" data-testid={`count-${p.name}`}>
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
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          {show === 'todo' && !needle && !cat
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
                    {shortDate(c.submittedAt.slice(0, 10))}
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
}: {
  p: StockRow;
  open: boolean;
  admin: boolean;
  onToggle: (id: string) => void;
  onDone: () => void;
}) {
  return (
    <div className={open ? undefined : 'lazy-row'}>
      <button
        type="button"
        className="list-row as-button"
        data-testid={`stock-${p.name}`}
        aria-expanded={open}
        onClick={() => onToggle(p.productId)}
      >
        <span className="ico">
          <Icon name="stock" />
        </span>
        <span className="grow">
          <b>{p.name}</b>
          <span className="muted small">
            {p.productCode ? `${p.productCode} · ` : ''}
            {p.nearestExpiry
              ? t('next expiry {nearestExpiry}', { nearestExpiry: shortDate(p.nearestExpiry) })
              : t(t('no expiry'))}
          </span>
        </span>
        {p.expired ? <span className="pill bad">{t('Expired')}</span> : null}
        <b
          className="num"
          data-testid="on-hand"
          style={{
            color: p.onHand < 0 ? 'var(--red)' : undefined,
            minWidth: 40,
            textAlign: 'right',
          }}
        >
          {p.onHand}
        </b>
      </button>
      {open ? <ItemDetail p={p} admin={admin} onDone={onDone} /> : null}
    </div>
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
}: {
  items: StockRow[];
  open: string | null;
  admin: boolean;
  toggle: (id: string) => void;
  reload: () => void;
}) {
  const first = useMemo(() => items.slice(0, 30), [items]);
  const rows = useDeferredValue(items, first);
  return (
    <div className="card list">
      {rows.map((p) => (
        <StockItem
          key={p.productId}
          p={p}
          open={open === p.productId}
          admin={admin}
          onToggle={toggle}
          onDone={reload}
        />
      ))}
    </div>
  );
}

type View = 'stock' | 'expiring' | 'count' | 'approve';

export default function Inventory() {
  const { org } = useSession();
  const admin = org?.role === 'admin';
  const seller = org?.organization.type === 'distributor';
  const [view, setView] = useState<View>('stock');
  const [moving, setMoving] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const stock = useLoad(
    () => get<{ items: StockRow[] }>(`/market/stock?q=${encodeURIComponent(query)}`),
    [query],
  );
  const expiring = useExpiring();
  const pending = usePending(admin);
  const { reload: reloadStock } = stock;
  const { reload: reloadExpiring } = expiring;
  const { reload: reloadPending } = pending;
  const reload = useCallback(() => {
    void reloadStock();
    void reloadExpiring();
    void reloadPending();
  }, [reloadStock, reloadExpiring, reloadPending]);
  const toggle = useCallback((id: string) => setOpen((o) => (o === id ? null : id)), []);
  const views: [View, string][] = [
    ['stock', t('Stock')],
    [
      'expiring',
      `${t('Expiring')}${expiring.data?.items.length ? ` (${expiring.data.items.length})` : ''}`,
    ],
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
          <input placeholder={t('Search stock')} value={q} onChange={(e) => setQ(e.target.value)} />
          <Loaded
            state={stock}
            isEmpty={(d) => !d.items.length}
            empty={t('No products yet. Add products first, then stock them in.')}
          >
            {(d) => (
              <StockList
                items={d.items}
                open={open}
                admin={admin}
                toggle={toggle}
                reload={reload}
              />
            )}
          </Loaded>
          {admin ? <AlertDays /> : null}
        </>
      ) : null}
      {view === 'expiring' ? <ExpiringList state={expiring} onDone={reload} /> : null}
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
