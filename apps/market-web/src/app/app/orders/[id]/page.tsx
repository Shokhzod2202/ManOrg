'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Correction } from '../../../../components/delivery-changes';
import { saveFile } from '../../../../components/invoices';
import {
  Confirm,
  Deliver,
  delivered,
  type Order,
  stage,
} from '../../../../components/order-process';
import { ErrorNote, Loaded } from '../../../../components/ui';
import { get, patch, post } from '../../../../lib/api';
import { shortDate } from '../../../../lib/format';
import { useHabit } from '../../../../lib/habits';
import { getLocale, mark, t } from '../../../../lib/i18n';
import { COPY_TYPES, type CopyType, pickCopy } from '../../../../lib/pick-copy';
import { useAction, useLoad } from '../../../../lib/use-load';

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

/**
 * Decided 2026-12-10 (owner): everything about one store's order on one page: the lines, the pick
 * list (code and amount), the invoice, the expected delivery time, the driver and loader, checking
 * and confirming, recording the delivery and, once delivered, a correction.
 */
export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const order = useLoad(() => get<Order>(`/orders/${id}`), [id]);
  return (
    <div className="stack" data-testid="order-page">
      <Link href="/app/orders" className="small">
        ‹ {t('Orders')}
      </Link>
      <Loaded state={order}>
        {(o) => <Body o={o} reload={() => void order.reload()} set={order.setData} />}
      </Loaded>
    </div>
  );
}

function Body({ o, reload, set }: { o: Order; reload: () => void; set: (o: Order) => void }) {
  const [label, tone] = stage(o);
  const done = delivered(o);
  const open = o.status === 'placed' && !done;
  const [view, setView] = useState<'pick' | 'confirm' | 'deliver' | null>(null);
  const act = useAction();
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

  return (
    <>
      <section className="card stack">
        <div className="row between">
          <div>
            <h1 style={{ margin: 0 }}>{o.contractor.name}</h1>
            <div className="muted small">
              {t('Delivery {deliveryDate}', { deliveryDate: shortDate(o.deliveryDate) })}
              {o.expectedTime
                ? ` · ${o.expectedTime}`
                : o.approxTime
                  ? ` · ${o.approxTime.start}–${o.approxTime.end}`
                  : ''}
            </div>
          </div>
          <span className={`pill ${tone}`}>{label}</span>
        </div>
        {open && !o.processingAt ? (
          <button type="button" disabled={act.busy} onClick={() => void process()}>
            {t('Process')}
          </button>
        ) : null}
        <div className="list" style={{ padding: 0 }}>
          {o.lines.map((l) => (
            <div key={l.productId} className="list-row row between">
              <span>{l.productName}</span>
              <b>× {l.quantity}</b>
            </div>
          ))}
        </div>
        {o.sellerNote ? (
          <div className="notice small">
            <b>{t('Your note')}:</b> {o.sellerNote}
          </div>
        ) : null}
        <div className="chip-row">
          <button
            type="button"
            className={view === 'pick' ? 'small-btn' : 'small-btn ghost'}
            onClick={() => toggle('pick')}
            data-testid="pick-open"
          >
            {t('Pick list')}
          </button>
          <button
            type="button"
            className="small-btn ghost"
            disabled={act.busy}
            onClick={() => void invoice()}
            data-testid="order-invoice"
          >
            {done ? t('Invoice') : t('Invoice (estimate)')}
          </button>
          {open && !o.confirmedAt ? (
            <button
              type="button"
              className={view === 'confirm' ? 'small-btn' : 'small-btn ghost'}
              onClick={() => toggle('confirm')}
            >
              {t('Check and confirm')}
            </button>
          ) : null}
          {open ? (
            <button
              type="button"
              className={view === 'deliver' ? 'small-btn' : 'small-btn ghost'}
              onClick={() => toggle('deliver')}
              data-testid="deliver-open"
            >
              {t('Record delivery')}
            </button>
          ) : null}
        </div>
        <ErrorNote error={act.error} />
        {view === 'pick' ? <PickList id={o.id} /> : null}
        {view === 'confirm' ? (
          <Confirm
            o={o}
            onDone={() => {
              setView(null);
              reload();
            }}
          />
        ) : null}
        {view === 'deliver' ? (
          <Deliver
            o={o}
            onDone={() => {
              setView(null);
              reload();
            }}
          />
        ) : null}
        {done && o.status === 'placed' ? (
          <Correction
            date={o.deliveryDate}
            match={(d) => d.contractor.id === o.contractor.id}
            onChanged={reload}
          />
        ) : null}
      </section>
      {open ? <Handling key={o.version} o={o} onSaved={set} /> : null}
    </>
  );
}

const COPY_LABELS: Record<CopyType, string> = {
  code: mark('by Product Code'),
  barcode: mark('by Barcode'),
  full: mark('Full copy'),
};

function PickList({ id }: { id: string }) {
  const list = useLoad(() => get<{ items: PickItem[] }>(`/orders/${id}/pick-list`), [id]);
  const [copied, setCopied] = useState(false);
  // Decided 2026-12-11 (owner): copy by product code (default), by barcode, or the full table,
  // for bulk input into a store's inventory app. Smart defaults learn the type copied most.
  const [type, setType, learned] = useHabit<CopyType>('pick.copy', 'code', COPY_TYPES);
  const amount = (i: PickItem) =>
    i.boxes !== null && i.caseQuantity
      ? `${i.quantity} (${t('{n} boxes', { n: i.boxes })}${i.loose ? ` + ${i.loose}` : ''})`
      : String(i.quantity);
  return (
    <Loaded state={list}>
      {(d) => {
        const copy = pickCopy(d.items, type, (i) => `${i.code ?? '-'}\t${i.name}\t${amount(i)}`);
        return (
          <div className="stack" data-testid="pick-list">
            <table>
              <thead>
                <tr>
                  <th>{t('Code')}</th>
                  <th>{t('Product')}</th>
                  <th className="num">{t('Amount')}</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((i) => (
                  <tr key={i.productId}>
                    <td className="muted">{i.code ?? '—'}</td>
                    <td>{i.name}</td>
                    <td className="num">
                      <b>{amount(i)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
      }}
    </Loaded>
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
      <h2 style={{ margin: 0 }}>{t('Delivery')}</h2>
      <label>
        {t('Expected delivery time')}
        <input
          type="time"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          data-testid="expected-time"
        />
      </label>
      {!time && o.approxTime ? (
        <p className="muted small" style={{ margin: 0 }}>
          {t('Empty uses this store’s usual time, {start}–{end}.', {
            start: o.approxTime.start,
            end: o.approxTime.end,
          })}
        </p>
      ) : null}
      {pick('driver', driverId, setDriver)}
      {pick('loader', loaderId, setLoader)}
      <p className="muted small" style={{ margin: 0 }}>
        {t('Mark drivers and loaders in People to see them first.')}{' '}
        <Link href="/app/staff">{t('People')}</Link>
      </p>
      <ErrorNote error={act.error} />
      {dirty ? (
        <div className="row">
          <button
            type="button"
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
            {t('Save')}
          </button>
        </div>
      ) : null}
    </section>
  );
}
