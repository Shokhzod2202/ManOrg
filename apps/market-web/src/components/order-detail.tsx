'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Correction } from './delivery-changes';
import { saveFile } from './invoices';
import { CompleteDelivery, Confirm, Deliver, delivered, type Order, stage } from './order-process';
import { Icon } from './icons';
import { ErrorNote } from './ui';
import { get, patch, post } from '../lib/api';
import { count, shortDate, won } from '../lib/format';
import { useHabit } from '../lib/habits';
import { getLocale, mark, t } from '../lib/i18n';
import { COPY_TYPES, type CopyType, pickCopy } from '../lib/pick-copy';
import { useAction, useLoad } from '../lib/use-load';

interface PickItem {
  productId: string;
  code: string | null;
  barcode: string | null;
  name: string;
  quantity: number;
  caseQuantity: number | null;
  boxes: number | null;
  loose: number | null;
}
interface Member {
  id: string;
  role: string;
  status: string;
  displayName: string | null;
  workRoles?: string[];
  user: { id: string; name: string };
}

/** Ticks from picking, kept on this phone only (a convenience; nothing is saved on the server). */
const pickedKey = (id: string) => `haydar.store.picked.${id}`;
function readPicked(id: string): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(pickedKey(id)) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function writePicked(id: string, ids: string[]) {
  try {
    if (ids.length) window.localStorage.setItem(pickedKey(id), JSON.stringify(ids));
    else window.localStorage.removeItem(pickedKey(id));
  } catch {
    // Storage blocked (private mode): the ticks last until the page closes.
  }
}

const STEPS = [mark('Placed'), mark('Processing'), mark('Confirmed'), mark('Delivered')];

/** The last step done: 0 placed, 1 processing, 2 confirmed, 3 delivered. */
export function reached(o: Order): number {
  if (delivered(o)) return 3;
  if (o.confirmedAt) return 2;
  return o.processingAt ? 1 : 0;
}

/**
 * Decided 2026-12-10 (owner): everything about one store's order in one card: the lines, the pick
 * list (code and amount), the invoice, the expected delivery time, the driver and loader, checking
 * and confirming, recording the delivery and, once delivered, a correction. Shown on the order's
 * own page and, decided 2026-12-14 (owner), as the due order on the store's page.
 *
 * Decided 2026-12-15 (owner): the page leads with where the order is (Placed, Processing,
 * Confirmed, Delivered, done steps ticked) and one big button for the next step; the other tools
 * sit under it as equal tiles. The products show code, amount and boxes; Pick list turns them into
 * a tick list with "3 of 7 picked".
 */
export function OrderDetail({
  o,
  reload,
  set,
  storeLink = false,
}: {
  o: Order;
  reload: () => void;
  set: (o: Order) => void;
  /** On the order's own page the store's name opens the store's page. */
  storeLink?: boolean;
}) {
  const [label, tone] = stage(o);
  const done = delivered(o);
  const open = o.status === 'placed' && !done;
  const step = reached(o);
  const [view, setView] = useState<'pick' | 'confirm' | 'deliver' | null>(null);
  const act = useAction();
  const pick = useLoad(
    () => get<{ items: PickItem[] }>(`/orders/${o.id}/pick-list`),
    [o.id, o.version],
  );
  const process = () => act.run(async () => set(await post<Order>(`/orders/${o.id}/process`)));
  const invoice = () =>
    act.run(async () => {
      const lang = getLocale();
      const url =
        done && o.delivery
          ? `/finance/deliveries/${o.delivery.id}/invoice.pdf?lang=${lang}`
          : `/orders/${o.id}/invoice.pdf?lang=${lang}`;
      const pdf = await get<Blob>(url, { blob: true });
      const name = `${done ? 'INV' : 'ORD'}-${o.deliveryDate.replaceAll('-', '')}-${o.contractor.name}.pdf`;
      await saveFile(new File([pdf], name, { type: 'application/pdf' }));
    });
  const toggle = (v: typeof view) => setView(view === v ? null : v);
  const closeAndReload = () => {
    setView(null);
    reload();
  };
  const pieces = o.lines.reduce((n, l) => n + l.quantity, 0);
  const boxes = (pick.data?.items ?? []).reduce((n, i) => n + (i.boxes ?? 0), 0);
  // The one next step (goal gradient): start, then check and confirm, then complete.
  const next =
    o.status !== 'placed' || done
      ? null
      : !o.processingAt
        ? 'process'
        : !o.confirmedAt
          ? 'confirm'
          : 'complete';
  const when = o.expectedTime
    ? ` · ${o.expectedTime}`
    : o.approxTime
      ? ` · ${o.approxTime.start}–${o.approxTime.end}`
      : '';

  return (
    <>
      <section className="card stack order-hero">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <h1 className="order-store">
              {storeLink ? (
                <Link href={`/app/customers/${o.contractor.id}`}>{o.contractor.name}</Link>
              ) : (
                o.contractor.name
              )}
            </h1>
            <div className="muted small">
              {t('Delivery {deliveryDate}', { deliveryDate: shortDate(o.deliveryDate) })}
              {when}
            </div>
          </div>
          <span className={`pill ${tone}`}>{label}</span>
        </div>
        {o.status === 'placed' ? (
          <ol className="order-steps" aria-label={t('Order progress')} data-testid="order-steps">
            {STEPS.map((s, i) => (
              <li
                key={s}
                className={i <= step ? 'done' : i === step + 1 ? 'now' : ''}
                aria-current={i === step ? 'step' : undefined}
              >
                <span className="dot" aria-hidden>
                  {i <= step ? <Icon name="check" size={14} /> : i + 1}
                </span>
                <span className="step-name">{t(s)}</span>
              </li>
            ))}
          </ol>
        ) : null}
        <div className="order-facts" data-testid="order-facts">
          <span>{count(o.lines.length, 'product')}</span>
          <span>{count(pieces, 'piece')}</span>
          {boxes ? (
            <span>{boxes === 1 ? t('{n} box', { n: boxes }) : t('{n} boxes', { n: boxes })}</span>
          ) : null}
          {o.value ? (
            <span>
              {o.value.kind === 'estimate'
                ? t('{amount} estimate', { amount: won(o.value.amount) })
                : t('{amount} delivered', { amount: won(o.value.amount) })}
            </span>
          ) : null}
        </div>
        {o.creditOver ? (
          <div className="notice warn small" data-testid="credit-over">
            {t('{amount} over the credit limit', { amount: won(o.creditOver) })}
          </div>
        ) : null}
        {o.sellerNote ? (
          <div className="notice small">
            <b>{t('Your note')}:</b> {o.sellerNote}
          </div>
        ) : null}
        {next === 'process' ? (
          <button
            type="button"
            className="order-next"
            disabled={act.busy}
            onClick={() => void process()}
            data-testid="order-next"
          >
            {t('Start processing')}
          </button>
        ) : null}
        {next === 'confirm' ? (
          <button
            type="button"
            className={view === 'confirm' ? 'order-next ghost' : 'order-next'}
            onClick={() => toggle('confirm')}
            data-testid="order-next"
          >
            {t('Check and confirm')}
          </button>
        ) : null}
        {next === 'complete' && view !== 'deliver' ? (
          <CompleteDelivery o={o} onDone={reload} />
        ) : null}
        <div className="order-tools">
          <button
            type="button"
            className={view === 'pick' ? 'on' : ''}
            aria-pressed={view === 'pick'}
            onClick={() => toggle('pick')}
            data-testid="pick-open"
          >
            <Icon name="orders" size={20} />
            {t('Pick list')}
          </button>
          <button
            type="button"
            disabled={act.busy}
            onClick={() => void invoice()}
            data-testid="order-invoice"
          >
            <Icon name="doc" size={20} />
            {done ? t('Invoice') : t('Invoice (estimate)')}
          </button>
          {open ? (
            <button
              type="button"
              className={view === 'deliver' ? 'on' : ''}
              aria-pressed={view === 'deliver'}
              onClick={() => toggle('deliver')}
              data-testid="deliver-open"
            >
              <Icon name="truck" size={20} />
              {t('Record delivery')}
            </button>
          ) : null}
          {open && next === 'process' ? (
            <button
              type="button"
              className={view === 'confirm' ? 'on' : ''}
              aria-pressed={view === 'confirm'}
              onClick={() => toggle('confirm')}
            >
              <Icon name="check" size={20} />
              {t('Check and confirm')}
            </button>
          ) : null}
        </div>
        {open && next === 'confirm' && view !== 'deliver' ? (
          <CompleteDelivery o={o} onDone={reload} ghost />
        ) : null}
        <ErrorNote error={act.error} />
        {view === 'confirm' ? <Confirm o={o} onDone={closeAndReload} /> : null}
        {view === 'deliver' ? <Deliver o={o} onDone={closeAndReload} /> : null}
        {done && o.status === 'placed' ? (
          <Correction
            date={o.deliveryDate}
            match={(d) => d.contractor.id === o.contractor.id}
            onChanged={reload}
          />
        ) : null}
      </section>
      {view !== 'confirm' && view !== 'deliver' ? (
        <Products o={o} items={pick.data?.items ?? null} picking={view === 'pick'} />
      ) : null}
      {open ? <Handling key={o.version} o={o} onSaved={set} /> : null}
    </>
  );
}

const COPY_LABELS: Record<CopyType, string> = {
  code: mark('by Product Code'),
  barcode: mark('by Barcode'),
  full: mark('Full copy'),
};

const amountOf = (i: PickItem) =>
  i.boxes !== null && i.caseQuantity
    ? `${i.quantity} (${t('{n} boxes', { n: i.boxes })}${i.loose ? ` + ${i.loose}` : ''})`
    : String(i.quantity);

/**
 * The order's products with code, amount and boxes. While picking, each row is a tick (kept on
 * this phone) with a progress bar, and the list can be copied for a store's inventory app.
 */
function Products({ o, items, picking }: { o: Order; items: PickItem[] | null; picking: boolean }) {
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => setPicked(readPicked(o.id)), [o.id]);
  const byId = new Map((items ?? []).map((i) => [i.productId, i]));
  const rows = o.lines.map((l) => ({ line: l, item: byId.get(l.productId) }));
  const ticked = rows.filter((r) => picked.includes(r.line.productId)).length;
  const tick = (id: string) => {
    const nextIds = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    setPicked(nextIds);
    writePicked(o.id, nextIds);
  };
  return (
    <section className="card stack" data-testid={picking ? 'pick-list' : 'order-lines'}>
      <div className="row between">
        <h2 style={{ margin: 0 }}>{picking ? t('Pick list') : t('Products')}</h2>
        {picking ? (
          <span className={ticked === rows.length ? 'pill ok' : 'pill'} data-testid="pick-progress">
            {t('{n} of {total} picked', { n: ticked, total: rows.length })}
          </span>
        ) : (
          <span className="muted small">{rows.length}</span>
        )}
      </div>
      {picking ? (
        <div className="pick-bar" aria-hidden>
          <span style={{ width: `${rows.length ? (ticked / rows.length) * 100 : 0}%` }} />
        </div>
      ) : null}
      <div className="list order-lines" style={{ padding: 0 }}>
        {rows.map(({ line, item }) => {
          const on = picked.includes(line.productId);
          const body = (
            <>
              {picking ? (
                <span className={on ? 'pick-box on' : 'pick-box'} aria-hidden>
                  {on ? <Icon name="check" size={16} /> : null}
                </span>
              ) : null}
              <span className="grow line-name">
                <span>{line.productName}</span>
                {item?.code ? <span className="muted small">{item.code}</span> : null}
              </span>
              <span className="line-qty">
                <b>× {line.quantity}</b>
                {item?.boxes && item.caseQuantity ? (
                  <span className="muted small">
                    {t('{n} boxes', { n: item.boxes })}
                    {item.loose ? ` + ${item.loose}` : ''}
                  </span>
                ) : null}
              </span>
            </>
          );
          return picking ? (
            <button
              key={line.productId}
              type="button"
              className={on ? 'list-row order-line ticked' : 'list-row order-line'}
              aria-pressed={on}
              onClick={() => tick(line.productId)}
            >
              {body}
            </button>
          ) : (
            <div key={line.productId} className="list-row order-line">
              {body}
            </div>
          );
        })}
      </div>
      {picking && items ? <PickCopy items={items} /> : null}
      {picking && ticked > 0 ? (
        <button
          type="button"
          className="small-btn ghost"
          style={{ alignSelf: 'flex-start', justifySelf: 'start', width: 'auto' }}
          onClick={() => {
            setPicked([]);
            writePicked(o.id, []);
          }}
        >
          {t('Clear ticks')}
        </button>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-12-11 (owner): copy by product code (default), by barcode, or the full table,
 * for bulk input into a store's inventory app. Smart defaults learn the type copied most.
 */
function PickCopy({ items }: { items: PickItem[] }) {
  const [copied, setCopied] = useState(false);
  const [type, setType, learned] = useHabit<CopyType>('pick.copy', 'code', COPY_TYPES);
  const copy = pickCopy(items, type, (i) => `${i.code ?? '-'}\t${i.name}\t${amountOf(i)}`);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row">
        <button
          type="button"
          className="small-btn ghost"
          disabled={!copy.text}
          data-testid="pick-copy"
          onClick={() =>
            void navigator.clipboard.writeText(copy.text).then(() => {
              setCopied(true);
              setType(type);
            })
          }
        >
          {copied ? t('Copied') : t('Copy')}
        </button>
        <select
          value={type}
          style={{ width: 'auto' }}
          aria-label={t('Copy as')}
          data-testid="pick-copy-type"
          onChange={(e) => {
            setType(e.target.value as CopyType, false);
            setCopied(false);
          }}
        >
          {COPY_TYPES.map((c) => (
            <option key={c} value={c}>
              {t(COPY_LABELS[c])}
            </option>
          ))}
        </select>
      </div>
      {copy.missing.length ? (
        <span className="muted small" data-testid="pick-copy-missing">
          {type === 'barcode'
            ? t('Left out, no unit barcode: {names}', { names: copy.missing.join(', ') })
            : t('Left out, no product code: {names}', { names: copy.missing.join(', ') })}
        </span>
      ) : null}
      {learned ? (
        <span className="muted small" data-testid="smart-default-note">
          {t('✨ Opened on what you usually pick. Change it any time.')}
        </span>
      ) : null}
    </div>
  );
}

/** Expected time, driver and loader for this order. */
function Handling({ o, onSaved }: { o: Order; onSaved: (o: Order) => void }) {
  const members = useLoad(() => get<{ items: Member[] }>('/members?status=active'));
  const [time, setTime] = useState(o.expectedTime ?? '');
  const [driverId, setDriver] = useState(o.driver?.id ?? '');
  const [loaderId, setLoader] = useState(o.loader?.id ?? '');
  const act = useAction();
  const dirty =
    time !== (o.expectedTime ?? '') ||
    driverId !== (o.driver?.id ?? '') ||
    loaderId !== (o.loader?.id ?? '');
  const people = (job: string) =>
    [...(members.data?.items ?? [])].sort(
      (a, b) =>
        Number((b.workRoles ?? []).includes(job)) - Number((a.workRoles ?? []).includes(job)) ||
        (a.displayName || a.user.name).localeCompare(b.displayName || b.user.name),
    );
  const pick = (job: 'driver' | 'loader', value: string, setValue: (v: string) => void) => (
    <label>
      {job === 'driver' ? t('Driver') : t('Loader')}
      <select value={value} onChange={(e) => setValue(e.target.value)} data-testid={`pick-${job}`}>
        <option value="">{t('Nobody yet')}</option>
        {people(job).map((m) => (
          <option key={m.user.id} value={m.user.id}>
            {m.displayName || m.user.name}
            {(m.workRoles ?? []).includes(job)
              ? ` · ${job === 'driver' ? t('Driver') : t('Loader')}`
              : ''}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="card stack" data-testid="order-handling">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{t('Delivery')}</h2>
        {o.driver ? (
          <span className="muted small">
            <Icon name="truck" size={16} /> {o.driver.name}
          </span>
        ) : null}
      </div>
      <label>
        {t('Expected delivery time')}
        <input
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          data-testid="expected-time"
        />
      </label>
      {o.approxTime && time !== o.approxTime.start ? (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="small-btn ghost"
            onClick={() => setTime(o.approxTime?.start ?? '')}
            data-testid="usual-time"
          >
            {t('Usual time {start}', { start: o.approxTime.start })}
          </button>
          {!time ? (
            <span className="muted small">
              {t('Empty uses this store’s usual time, {start}–{end}.', {
                start: o.approxTime.start,
                end: o.approxTime.end,
              })}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="order-people">
        {pick('driver', driverId, setDriver)}
        {pick('loader', loaderId, setLoader)}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        {t('Mark drivers and loaders in People to see them first.')}{' '}
        <Link href="/app/staff">{t('People')}</Link>
      </p>
      <ErrorNote error={act.error} />
      {dirty ? (
        <div className="row">
          <button
            type="button"
            className="grow"
            disabled={act.busy}
            data-testid="handling-save"
            onClick={() =>
              void act.run(async () =>
                onSaved(
                  await patch<Order>(`/orders/${o.id}/handling`, {
                    version: o.version,
                    expectedTime: time || null,
                    driverId: driverId || null,
                    loaderId: loaderId || null,
                  }),
                ),
              )
            }
          >
            {t('Save delivery details')}
          </button>
        </div>
      ) : null}
    </section>
  );
}
