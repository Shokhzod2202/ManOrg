'use client';
import Link from 'next/link';
import { BalanceAgreement } from './balance-agreement';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import { Icon } from './icons';
import { RangePicker } from './store-orders';
import { ErrorNote, FieldError, Loaded } from './ui';
import { get, patch, post, put } from '../lib/api';
import { seoulDate, shortDate, won } from '../lib/format';
import { useHabit } from '../lib/habits';
import { mark, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

/** What the store owes a Manual supplier; `owed` null: the store does not keep it here yet. */
export interface OwnBalance {
  supplierId: string;
  name: string;
  archived: boolean;
  startedOn: string | null;
  owed: number | null;
  unpricedLines: number;
}
export const ownBalances = async () =>
  (await get<{ items: OwnBalance[] }>('/market/custom-suppliers/balances')).items;

type Method = 'transfer' | 'cash' | 'card' | 'other';
const METHODS: readonly Method[] = ['transfer', 'cash', 'card', 'other'];
export const METHOD_LABEL: Record<Method, string> = {
  transfer: mark('Bank transfer'),
  cash: mark('Cash'),
  card: mark('Card'),
  other: mark('Another way'),
};

interface OwnPayment {
  id: string;
  amount: number;
  paidOn: string;
  method: Method;
  note: string | null;
  removed: boolean;
  proofUrl: string | null;
  version: number;
}
type Entry =
  | {
      kind: 'order';
      id: string;
      date: string;
      amount: number;
      number: number;
      unpricedLines: number;
    }
  | (OwnPayment & { kind: 'payment'; date: string; counts: boolean });
interface Finance {
  startedOn: string | null;
  openingBalance: number;
  received: number;
  paid: number;
  owed: number | null;
  unpricedLines: number;
  period: { received: number; paid: number };
  entries: Entry[];
  version: number;
}

/**
 * Decided 2026-12-29 (owner, issue 167): the Finance tab of a Manual supplier. The store sets the
 * day it starts and what it owed that morning; orders taken into stock add to it and payments it
 * logs take it down. Store admins only: a Manager does not see it.
 */
export function OwnSupplierMoney({ supplierId }: { supplierId: string }) {
  const [days, setDays] = useState(90);
  const [open, setOpen] = useState<'pay' | 'start' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const state = useLoad(
    () =>
      get<Finance>(
        `/market/custom-suppliers/${supplierId}/finance?from=${seoulDate(-days)}&to=${seoulDate()}`,
      ),
    [supplierId, days],
  );
  const done = () => {
    setOpen(null);
    setEditing(null);
    void state.reload();
  };
  return (
    <>
      {/* Decided 2026-12-29 (owner, issue 167): only while the supplier looks after the page. */}
      <BalanceAgreement
        side="store"
        path={`/market/custom-suppliers/${supplierId}/balance`}
        onAgreed={() => void state.reload()}
      />
      <Loaded state={state}>
        {(f) =>
          f.startedOn === null || open === 'start' ? (
            <StartMoney
              supplierId={supplierId}
              f={f}
              onDone={done}
              onCancel={f.startedOn === null ? undefined : () => setOpen(null)}
            />
          ) : (
            <div className="stack" data-testid="own-money">
              <section className="card stack" style={{ gap: 6 }}>
                <span className="muted small">
                  {f.owed! < 0 ? t('You paid ahead') : t('You owe')}
                </span>
                <p className="big" style={{ margin: 0 }} data-testid="own-owed">
                  {won(Math.abs(f.owed!))}
                </p>
                <span className="muted small">
                  {t('{received} taken into stock, {paid} paid since {date}', {
                    received: won(f.received),
                    paid: won(f.paid),
                    date: shortDate(f.startedOn),
                  })}
                </span>
                <span className="row between">
                  <span className="muted small">
                    {f.openingBalance < 0
                      ? t('They owed you {amount} at the start', { amount: won(-f.openingBalance) })
                      : t('You owed {amount} at the start', { amount: won(f.openingBalance) })}
                  </span>
                  <button
                    type="button"
                    className="ghost small"
                    data-testid="change-start"
                    onClick={() => setOpen('start')}
                  >
                    {t('Change')}
                  </button>
                </span>
                {f.unpricedLines ? (
                  <div className="notice">
                    {t('{n} items taken into stock have no price, so they are not counted.', {
                      n: f.unpricedLines,
                    })}
                  </div>
                ) : null}
              </section>
              {open === 'pay' ? (
                <LogOwnPayment
                  suppliers={[{ supplierId, startedOn: f.startedOn }]}
                  onDone={done}
                  onCancel={() => setOpen(null)}
                />
              ) : (
                <button type="button" onClick={() => setOpen('pay')} data-testid="log-payment">
                  {t('Log a payment')}
                </button>
              )}
              <RangePicker days={days} onDays={setDays} />
              <span className="muted small">
                {t('In these dates: {received} taken into stock, {paid} paid', {
                  received: won(f.period.received),
                  paid: won(f.period.paid),
                })}
              </span>
              {f.entries.length ? (
                <div className="list">
                  {f.entries.map((e) =>
                    e.kind === 'order' ? (
                      <Link
                        key={e.id}
                        className="list-row"
                        data-testid="money-order"
                        href={`/app/suppliers/own/${supplierId}/orders/${e.id}`}
                      >
                        <span className="grow">
                          <b>{t('Order #{n}', { n: e.number })}</b>
                          <span className="muted small">
                            {t('Taken into stock {date}', { date: shortDate(e.date) })}
                          </span>
                        </span>
                        <b>{won(e.amount)}</b>
                        <Icon name="right" size={20} />
                      </Link>
                    ) : editing === e.id ? (
                      <div key={e.id} className="list-row">
                        <EditPayment
                          supplierId={supplierId}
                          p={e}
                          startedOn={f.startedOn!}
                          onDone={done}
                          onCancel={() => setEditing(null)}
                        />
                      </div>
                    ) : (
                      <PaymentLine
                        key={e.id}
                        supplierId={supplierId}
                        p={e}
                        onEdit={() => setEditing(e.id)}
                        onDone={done}
                      />
                    ),
                  )}
                </div>
              ) : (
                <div className="empty">{t('Nothing in these dates.')}</div>
              )}
            </div>
          )
        }
      </Loaded>
    </>
  );
}

function PaymentLine({
  supplierId,
  p,
  onEdit,
  onDone,
}: {
  supplierId: string;
  p: Entry & { kind: 'payment' };
  onEdit: () => void;
  onDone: () => void;
}) {
  const act = useAction();
  const restore = () =>
    void act
      .run(() =>
        post(`/market/custom-suppliers/${supplierId}/payments/${p.id}/restore`, undefined, {
          ifMatch: p.version,
        }),
      )
      .then((r) => r !== undefined && onDone());
  return (
    <div className="list-row" data-testid="money-payment">
      <span className="grow">
        <b className={p.removed ? 'muted' : ''}>{t(METHOD_LABEL[p.method])}</b>
        <span className="muted small">
          {t('Paid {date}', { date: shortDate(p.paidOn) })}
          {p.note ? ` · ${p.note}` : ''}
          {p.proofUrl ? (
            <>
              {' · '}
              <a href={p.proofUrl} target="_blank" rel="noreferrer">
                {t('Receipt')}
              </a>
            </>
          ) : null}
        </span>
        {!p.counts ? (
          <span className="row" style={{ marginTop: 4 }}>
            <span className="pill grey">
              {p.removed ? t('Removed, not counted') : t('Before the start, not counted')}
            </span>
          </span>
        ) : null}
        <ErrorNote error={act.error} />
      </span>
      <b style={p.counts ? undefined : { textDecoration: 'line-through' }}>−{won(p.amount)}</b>
      {p.removed ? (
        <button type="button" className="ghost small" disabled={act.busy} onClick={restore}>
          {t('Put it back')}
        </button>
      ) : (
        <button type="button" className="ghost small" onClick={onEdit}>
          {t('Edit')}
        </button>
      )}
    </div>
  );
}

/** The first day of this month: a likely start, shown and changeable. */
const monthStart = () => `${seoulDate().slice(0, 8)}01`;

function StartMoney({
  supplierId,
  f,
  onDone,
  onCancel,
}: {
  supplierId: string;
  f: Finance;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [startedOn, setStartedOn] = useState(f.startedOn ?? monthStart());
  const [who, setWho] = useState<'store' | 'supplier'>(f.openingBalance < 0 ? 'supplier' : 'store');
  const [amount, setAmount] = useState(String(Math.abs(f.openingBalance)));
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(amount || 0);
    void act
      .run(() =>
        put(
          `/market/custom-suppliers/${supplierId}/finance/start`,
          { startedOn, openingBalance: who === 'supplier' ? -n || 0 : n },
          { ifMatch: f.version },
        ),
      )
      .then((r) => r !== undefined && onDone());
  };
  return (
    <form className="card form" onSubmit={submit} data-testid="start-money">
      <h2 style={{ margin: 0 }}>{t('Keep what you owe here')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Pick the day to start from and what was owed that morning. After that, orders you take into stock add to it and payments you log take it down.',
        )}
      </p>
      <label>
        {t('Start from')}
        <input
          type="date"
          required
          max={seoulDate()}
          value={startedOn}
          onChange={(e) => setStartedOn(e.target.value)}
        />
        <FieldError fields={act.fields} name="startedOn" />
      </label>
      <div className="seg" role="tablist" aria-label={t('Who owed on that day')}>
        {(
          [
            ['store', t('I owed them')],
            ['supplier', t('They owed me')],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={who === k}
            className={who === k ? 'on' : ''}
            onClick={() => setWho(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <label>
        {t('Amount owed that morning (₩)')}
        <input
          type="number"
          min={0}
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <FieldError fields={act.fields} name="openingBalance" />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        {onCancel ? (
          <button type="button" className="ghost" onClick={onCancel}>
            {t('Cancel')}
          </button>
        ) : null}
        <button disabled={act.busy} data-testid="start-save">
          {onCancel ? t('Save') : t('Start keeping it')}
        </button>
      </div>
    </form>
  );
}

/** The fields every payment has; the way it was paid is a small row of choices. */
function PaymentFields({
  amount,
  paidOn,
  method,
  note,
  min,
  fields,
  set,
}: {
  amount: string;
  paidOn: string;
  method: Method;
  note: string;
  min: string;
  fields: ReturnType<typeof useAction>['fields'];
  set: (v: { amount?: string; paidOn?: string; method?: Method; note?: string }) => void;
}) {
  return (
    <>
      <label>
        {t('Amount (₩)')}
        <input
          type="number"
          min={1}
          inputMode="numeric"
          required
          value={amount}
          onChange={(e) => set({ amount: e.target.value })}
        />
        <FieldError fields={fields} name="amount" />
      </label>
      <label>
        {t('Paid on')}
        <input
          type="date"
          required
          min={min}
          max={seoulDate()}
          value={paidOn}
          onChange={(e) => set({ paidOn: e.target.value })}
        />
        <FieldError fields={fields} name="paidOn" />
      </label>
      <label>
        {t('Paid by')}
        <select value={method} onChange={(e) => set({ method: e.target.value as Method })}>
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {t(METHOD_LABEL[m])}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('Note (optional)')}
        <input value={note} maxLength={500} onChange={(e) => set({ note: e.target.value })} />
      </label>
    </>
  );
}

function ReceiptField({
  onFile,
  fields,
}: {
  onFile: (f: File | null) => void;
  fields: ReturnType<typeof useAction>['fields'];
}) {
  return (
    <label>
      {t('Receipt: picture or PDF (optional)')}
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
      <FieldError fields={fields} name="proof" />
    </label>
  );
}

/** Logs a payment to a Manual supplier; from the Payments page the supplier is picked first. */
export function LogOwnPayment({
  suppliers,
  onDone,
  onCancel,
}: {
  suppliers: { supplierId: string; name?: string; startedOn: string | null }[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [supplierId, setSupplierId] = useState(suppliers[0]?.supplierId ?? '');
  const [usual, learn, learned] = useHabit<Method>('supplier.paidBy', 'transfer', METHODS);
  const [f, setF] = useState({ amount: '', paidOn: seoulDate(), note: '' });
  const [method, setMethod] = useState<Method | null>(null);
  const [proof, setProof] = useState<File | null>(null);
  // One key per form: sending again after a lost answer does not log the payment twice.
  const key = useRef('');
  useEffect(() => {
    key.current = crypto.randomUUID();
  }, []);
  const act = useAction();
  const paidBy = method ?? usual;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const form = new FormData();
    form.set('amount', f.amount);
    form.set('paidOn', f.paidOn);
    form.set('method', paidBy);
    if (f.note.trim()) form.set('note', f.note.trim());
    if (proof) form.set('proof', proof);
    void act
      .run(() =>
        post(`/market/custom-suppliers/${supplierId}/payments`, form, {
          idempotencyKey: key.current,
        }),
      )
      .then((r) => {
        if (r === undefined) return;
        learn(paidBy);
        onDone();
      });
  };
  const change = (v: Partial<typeof f> & { method?: Method }) => {
    const { method: m, ...rest } = v;
    if (m) setMethod(m);
    else setF((x) => ({ ...x, ...rest }));
    // Anything changed is a new payment to the server.
    key.current = crypto.randomUUID();
  };
  return (
    <form className="card form" onSubmit={submit} data-testid="log-payment-form">
      <h2 style={{ margin: 0 }}>{t('Log a payment')}</h2>
      {suppliers.length > 1 || suppliers[0]?.name ? (
        <label>
          {t('Supplier')}
          <select
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              key.current = crypto.randomUUID();
            }}
          >
            {suppliers.map((s) => (
              <option key={s.supplierId} value={s.supplierId}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <PaymentFields
        {...f}
        method={paidBy}
        min={suppliers.find((s) => s.supplierId === supplierId)?.startedOn ?? ''}
        fields={act.fields}
        set={change}
      />
      {learned && method === null ? (
        <span className="muted small">{t('Set to how you usually pay.')}</span>
      ) : null}
      <ReceiptField onFile={setProof} fields={act.fields} />
      <ErrorNote error={act.error} />
      <div className="row">
        <button type="button" className="ghost" onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button disabled={act.busy || !supplierId} data-testid="log-payment-save">
          {act.busy ? t('Saving…') : t('Save payment')}
        </button>
      </div>
    </form>
  );
}

function EditPayment({
  supplierId,
  p,
  startedOn,
  onDone,
  onCancel,
}: {
  supplierId: string;
  p: OwnPayment;
  startedOn: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState({
    amount: String(p.amount),
    paidOn: p.paidOn,
    method: p.method,
    note: p.note ?? '',
  });
  const [proof, setProof] = useState<File | null>(null);
  const [asking, setAsking] = useState(false);
  // Saving the fields raises it, so a receipt that failed to upload can be sent again.
  const version = useRef(p.version);
  const act = useAction();
  const at = `/market/custom-suppliers/${supplierId}/payments/${p.id}`;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act
      .run(async () => {
        const saved = await patch<OwnPayment>(
          at,
          { ...f, amount: Number(f.amount), note: f.note.trim() || null },
          { ifMatch: version.current },
        );
        version.current = saved.version;
        if (!proof) return true;
        const form = new FormData();
        form.set('proof', proof);
        await post(`${at}/proof`, form);
        return true;
      })
      .then((r) => r && onDone());
  };
  const remove = () =>
    void act
      .run(() => post(`${at}/remove`, undefined, { ifMatch: version.current }))
      .then((r) => {
        setAsking(false);
        if (r !== undefined) onDone();
      });
  return (
    <form className="form" style={{ flex: 1 }} onSubmit={submit} data-testid="edit-payment">
      <PaymentFields
        {...f}
        min={startedOn}
        fields={act.fields}
        set={(v) => setF((x) => ({ ...x, ...v }))}
      />
      <ReceiptField onFile={setProof} fields={act.fields} />
      <ErrorNote error={act.error} />
      <div className="row">
        <button type="button" className="ghost" onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button disabled={act.busy}>{t('Save')}</button>
        <button type="button" className="ghost danger-text" onClick={() => setAsking(true)}>
          {t('Remove')}
        </button>
      </div>
      {asking ? (
        <ConfirmDialog
          title={t('Remove this payment of {amount}?', { amount: won(p.amount) })}
          line={t('It stays in the list, marked, and you can put it back.')}
          confirmLabel={t('Remove')}
          busy={act.busy}
          onConfirm={remove}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </form>
  );
}
