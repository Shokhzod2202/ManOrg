'use client';
import { type FormEvent, memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Icon } from '../../../components/icons';
import { Scanner } from '../../../components/scanner';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { ApiError, get, post, put } from '../../../lib/api';
import { daysUntil, shortDate } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';

interface StockRow {
  productId: string;
  name: string;
  productCode: string | null;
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
      setNote(`Found ${hit.product.name}.`);
    } catch (e) {
      setNote(
        e instanceof ApiError && e.status === 404
          ? `No product has barcode ${code}. Add it under products.`
          : 'Could not look it up.',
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
            ['receive', 'Stock in', 'Goods arrived'],
            ['sale', 'Sold', 'Taken off the shelf'],
            ['waste', 'Thrown away', 'Expired or damaged'],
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
          Product
          <select value={productId} onChange={(e) => setProductId(e.target.value)} required>
            <option value="">Choose…</option>
            {stock.map((p) => (
              <option key={p.productId} value={p.productId}>
                {p.name} ({p.onHand} on hand)
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1 }}>
          Quantity
          <input
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            inputMode="numeric"
            required
          />
        </label>
        {mode === 'receive' ? (
          <label style={{ flex: 1.5 }}>
            Expires on
            <input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          </label>
        ) : (
          <label style={{ flex: 2 }}>
            Note
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy || !productId}>Save</button>
        <span className="muted small">Sales and waste take the soonest-expiring stock first.</span>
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
      <span className="small">Alert admins this many days before expiry:</span>
      <input value={value} onChange={(e) => setText(e.target.value)} style={{ width: 120 }} />
      <button className="ghost" disabled={act.busy}>
        Save
      </button>
      <ErrorNote error={act.error} />
    </form>
  );
}

const KIND: Record<string, string> = {
  receive: 'Stock in',
  sale: 'Sold',
  delivery_out: 'Delivered',
  adjust: 'Correction',
  waste: 'Thrown away',
  count: 'Count',
  transfer_in: 'Moved in',
  transfer_out: 'Moved out',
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
                  {l.expiresOn ? ` until ${shortDate(l.expiresOn)}` : ''}
                </span>
              </div>
            ))
        ) : (
          <span className="muted">No stock.</span>
        )}
      </div>
      <h3 style={{ margin: 0 }}>Recent changes</h3>
      <Loaded state={moves} isEmpty={(d) => !d.items.length} empty="No changes yet.">
        {(d) => (
          <div className="small">
            {d.items.map((m) => (
              <div key={m.id} className="row between">
                <span>
                  {KIND[m.kind] ?? m.kind}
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
            aria-label="Correction, plus or minus"
            placeholder="+/−"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            style={{ width: 80 }}
            required
          />
          <input
            aria-label="Reason"
            placeholder="Reason, e.g. damaged"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            style={{ flex: 1 }}
            required
          />
          <button className="ghost" disabled={act.busy || !Number(qty) || !reason.trim()}>
            Correct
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
      empty="Nothing expires in the next 14 days."
    >
      {(d) => (
        <div className="card list" data-testid="expiring">
          {d.items.map((l) => (
            <div key={l.lotId} className="list-row">
              <span className="grow">
                <b>{l.product.name}</b>
                <span className="muted small">
                  {l.quantity} left · {l.location.name}
                </span>
              </span>
              <span
                className={`pill ${l.expired ? 'bad' : daysUntil(l.expiresOn) <= 3 ? 'warn' : ''}`}
              >
                {l.expired
                  ? `Expired ${shortDate(l.expiresOn)}`
                  : daysUntil(l.expiresOn) === 0
                    ? 'Today'
                    : daysUntil(l.expiresOn) === 1
                      ? 'Tomorrow'
                      : `In ${daysUntil(l.expiresOn)} days`}
              </span>
              {l.quantity > 0 ? (
                <button
                  className="ghost"
                  disabled={act.busy}
                  onClick={async () => {
                    const r = await act.run(() =>
                      post('/market/stock/out', {
                        kind: 'waste',
                        reason: l.expired ? 'Expired' : 'Near expiry',
                        lines: [{ productId: l.product.id, quantity: l.quantity, lotId: l.lotId }],
                      }),
                    );
                    if (r !== undefined) onDone();
                  }}
                >
                  Write off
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

/**
 * Count (store plan): type what is on the shelf; differences show before saving. An employee's
 * count waits for an admin; an admin's applies at once.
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
  const act = useAction();
  const typed = stock.filter((p) => (counted[p.productId] ?? '') !== '');
  const diffs = typed.filter((p) => Number(counted[p.productId]) !== p.onHand);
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
          ? 'Sent to an admin to approve. Stock changes once they approve.'
          : 'Saved. Stock now matches your count.',
      );
      onDone();
    }
  }
  return (
    <div className="stack" data-testid="count">
      <input
        placeholder="Where are you counting? e.g. aisle 3"
        aria-label="Where"
        value={where}
        onChange={(e) => setWhere(e.target.value)}
      />
      <div className="card list">
        {stock.map((p) => {
          const v = counted[p.productId] ?? '';
          const diff = v === '' ? 0 : Number(v) - p.onHand;
          return (
            <div key={p.productId} className="list-row" data-testid={`count-${p.name}`}>
              <span className="grow">
                <b>{p.name}</b>
                <span className="muted small">
                  App shows {p.onHand}
                  {diff ? (
                    <b style={{ color: 'var(--red)' }}>
                      {' '}
                      · difference {diff > 0 ? `+${diff}` : diff}
                    </b>
                  ) : null}
                </span>
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={`Counted ${p.name}`}
                value={v}
                onChange={(e) => setCounted({ ...counted, [p.productId]: e.target.value })}
                style={{ width: 80, textAlign: 'center' }}
              />
            </div>
          );
        })}
      </div>
      {msg ? <div className="notice">{msg}</div> : null}
      <ErrorNote error={act.error} />
      <div className="row between">
        <span className="muted small">
          {typed.length} counted · {diffs.length} difference{diffs.length === 1 ? '' : 's'}
        </span>
        <button disabled={act.busy || !typed.length} onClick={() => void submit()}>
          {admin ? 'Save count' : 'Send count'}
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
    <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No counts waiting.">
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
                <span className="pill warn">To approve</span>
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
                        <span className="pill ok">OK</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
              {rejecting === c.id ? (
                <input
                  aria-label="Reason"
                  placeholder="Why? e.g. count aisle 3 again"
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
                    Reject count
                  </button>
                ) : (
                  <>
                    <button className="ghost" onClick={() => setRejecting(c.id)}>
                      Reject
                    </button>
                    <button disabled={act.busy} onClick={() => void review(c.id, true)}>
                      Approve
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
            {p.nearestExpiry ? `next expiry ${shortDate(p.nearestExpiry)}` : 'no expiry'}
          </span>
        </span>
        {p.expired ? <span className="pill bad">Expired</span> : null}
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
    ['stock', 'Stock'],
    [
      'expiring',
      `Expiring${expiring.data?.items.length ? ` (${expiring.data.items.length})` : ''}`,
    ],
    ['count', 'Count'],
    ...(admin
      ? ([
          [
            'approve',
            `To approve${pending.data?.items.length ? ` (${pending.data.items.length})` : ''}`,
          ],
        ] as [View, string][])
      : []),
  ];

  return (
    <div className="stack">
      <PageHead
        title={seller ? 'Warehouse' : 'Stock'}
        sub="What is on the shelves, by expiry date."
        actions={
          view === 'stock' ? (
            <button onClick={() => setMoving(!moving)}>
              {moving ? 'Close' : 'Stock in or out'}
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
            onClick={() => setView(v)}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'stock' ? (
        <>
          {moving ? <Move stock={stock.data?.items ?? []} onDone={reload} /> : null}
          <input placeholder="Search stock" value={q} onChange={(e) => setQ(e.target.value)} />
          <Loaded
            state={stock}
            isEmpty={(d) => !d.items.length}
            empty="No products yet. Add products first, then stock them in."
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
        <Loaded state={stock} isEmpty={(d) => !d.items.length} empty="No products to count yet.">
          {(d) => <Count stock={d.items} admin={admin} onDone={reload} />}
        </Loaded>
      ) : null}
      {view === 'approve' && admin ? <Approvals state={pending} onDone={reload} /> : null}
    </div>
  );
}
