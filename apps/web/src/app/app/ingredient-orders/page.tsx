'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Flash } from '../../../components/toaster';
import { Empty, ErrorBox, Icon, Loading, PageHead } from '../../../components/ui';
import { type ApiError, formatDate, formatTime, patch, post, type Schemas } from '../../../lib/api';
import { t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';

type IngOrder = Schemas['IngredientOrder'];

const won = (n: number) => `₩${n.toLocaleString('en-US')}`;
const DONE_SHOWN = 30;
/** As the API: "Remind again" once an hour, counted from the order or the last reminder. */
const REMIND_EVERY_MS = 60 * 60 * 1000;

/** When "Remind again" works next; null when it works now. */
function remindFrom(o: IngOrder, now = Date.now()): Date | null {
  const next = new Date(o.remindedAt ?? o.createdAt).getTime() + REMIND_EVERY_MS;
  return next > now ? new Date(next) : null;
}

/**
 * Decided 2026-12-03: ingredient orders have their own page (in More), apart from Tasks. Three
 * steps (ING-5, ING-6): to buy, grouped by where it is bought; bought, waiting to be checked on
 * arrival; and the latest checked ones. Everyone sees every order of the organization. Admins
 * buy; anyone changes the amount of one not bought yet, reminds the admins again, and confirms a
 * bought one arrived.
 */
export default function IngredientOrdersPage() {
  const { admin } = useSession();
  const { data, error, loading, reload } = useApi<{ items: IngOrder[] }>(
    '/ingredient-orders',
    60_000,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const items = data?.items ?? [];
  const toBuy = items.filter((o) => o.status === 'requested');
  const bought = items.filter((o) => o.status === 'fulfilled');
  const checked = items.filter((o) => o.status === 'checked').slice(0, DONE_SHOWN);
  const shops = [...new Set(toBuy.map((o) => o.ingredient.source))].sort((a, b) =>
    a.localeCompare(b),
  );

  // A link from Ingredients or a notice opens here, at that order.
  useEffect(() => {
    const hash = window.location.hash;
    if (!data || !hash.startsWith('#io-')) return;
    const el = document.getElementById(hash.slice(1));
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('lit');
    const off = setTimeout(() => el.classList.remove('lit'), 2500);
    return () => clearTimeout(off);
  }, [data]);

  async function act(id: string, call: () => Promise<unknown>, done: string) {
    setBusy(id);
    setErr(null);
    setMsg(null);
    try {
      await call();
      setMsg(done);
      reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <PageHead title="Ingredient orders">
        <Link href="/app/ingredients" className="btn ghost">
          <Icon name="ingredients" size={18} />
          {t('Order an ingredient')}
        </Link>
      </PageHead>
      <ErrorBox error={error ?? err} onRetry={reload} />
      <Flash msg={msg} />
      {loading && !data ? <Loading /> : null}
      {data && !toBuy.length && !bought.length ? (
        <Empty>{t('Nothing to buy or check. New ingredient orders appear here.')}</Empty>
      ) : null}

      {toBuy.length ? (
        <section className="stack" data-testid="ing-to-buy">
          <h2 className="io-step">
            <span className="io-step-n">1</span>
            {t('To buy')}
            <span className="pill bad">{toBuy.length}</span>
          </h2>
          {shops.map((shop) => {
            const list = toBuy.filter((o) => o.ingredient.source === shop);
            const priced = list.filter((o) => o.packPrice !== null && o.packPrice !== undefined);
            const cost = priced.reduce((n, o) => n + (o.packPrice ?? 0) * o.quantity, 0);
            return (
              <div key={shop} className="card io-shop">
                <div className="row between wrap">
                  <b className="io-shop-name">{shop || t('No place set')}</b>
                  {priced.length ? (
                    <span className="muted small">
                      {t('about {amount}', { amount: won(cost) })}
                    </span>
                  ) : null}
                </div>
                {list.map((o) => (
                  <ToBuy
                    key={o.id}
                    o={o}
                    admin={admin}
                    busy={busy !== null}
                    onBought={() =>
                      void act(o.id, () => post(`/ingredient-orders/${o.id}/fulfil`), 'Bought.')
                    }
                    onAmount={(quantity) =>
                      act(
                        o.id,
                        () => patch(`/ingredient-orders/${o.id}`, { quantity }),
                        'Amount changed.',
                      )
                    }
                    onRemind={() =>
                      void act(
                        o.id,
                        () => post(`/ingredient-orders/${o.id}/remind`),
                        'The admins were reminded.',
                      )
                    }
                  />
                ))}
              </div>
            );
          })}
        </section>
      ) : null}

      {bought.length ? (
        <section className="stack" data-testid="ing-bought">
          <h2 className="io-step">
            <span className="io-step-n">2</span>
            {t('Bought · check when it arrives')}
            <span className="pill">{bought.length}</span>
          </h2>
          <div className="card">
            {bought.map((o) => (
              <Row
                key={o.id}
                o={o}
                extra={
                  o.fulfilledAt
                    ? t('Bought by {name}, {when}', {
                        name: o.fulfilledBy?.name ?? t('someone'),
                        when: `${formatDate(o.fulfilledAt.slice(0, 10))} ${formatTime(o.fulfilledAt)}`,
                      })
                    : undefined
                }
              >
                <button
                  className="btn"
                  disabled={busy !== null}
                  onClick={() =>
                    void act(
                      o.id,
                      () => post(`/ingredient-orders/${o.id}/check`),
                      'Marked as arrived.',
                    )
                  }
                >
                  <Icon name="check" size={16} />
                  {t('Arrived and checked')}
                </button>
              </Row>
            ))}
          </div>
        </section>
      ) : null}

      {checked.length ? (
        <details className="card io-done">
          <summary>
            <b>{t('Arrived')}</b>{' '}
            <span className="muted small">{t('latest {n}', { n: checked.length })}</span>
          </summary>
          {checked.map((o) => (
            <Row
              key={o.id}
              o={o}
              extra={
                o.checkedAt
                  ? t('Checked by {name}, {date}', {
                      name: o.checkedBy?.name ?? t('someone'),
                      date: formatDate(o.checkedAt.slice(0, 10)),
                    })
                  : undefined
              }
            >
              <span className="pill ok">{t('Checked')}</span>
            </Row>
          ))}
        </details>
      ) : null}
    </div>
  );
}

/** A row to buy: admins buy it; anyone changes the amount or reminds the admins again. */
function ToBuy({
  o,
  admin,
  busy,
  onBought,
  onAmount,
  onRemind,
}: {
  o: IngOrder;
  admin: boolean;
  busy: boolean;
  onBought: () => void;
  onAmount: (quantity: number) => Promise<void>;
  onRemind: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [packs, setPacks] = useState(o.quantity);
  const wait = remindFrom(o);
  return (
    <Row
      o={o}
      reminded={o.remindCount > 0}
      extra={
        o.remindCount > 0 && o.remindedAt
          ? t('Reminded {n}× · last {when}', {
              n: o.remindCount,
              when: `${formatDate(o.remindedAt.slice(0, 10))} ${formatTime(o.remindedAt)}`,
            })
          : undefined
      }
    >
      {editing ? (
        <form
          className="row io-amount"
          onSubmit={(e) => {
            e.preventDefault();
            void onAmount(packs).then(() => setEditing(false));
          }}
        >
          <input
            className="input qty"
            type="number"
            min={1}
            value={packs}
            onChange={(e) => setPacks(Math.max(1, Number(e.target.value)))}
            aria-label={t('Packs')}
            autoFocus
          />
          <button className="btn" disabled={busy || packs === o.quantity}>
            {t('Save')}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              setPacks(o.quantity);
              setEditing(false);
            }}
          >
            {t('Cancel')}
          </button>
        </form>
      ) : (
        <>
          {admin ? (
            <button className="btn" disabled={busy} onClick={onBought}>
              {t('Bought')}
            </button>
          ) : null}
          <button className="btn ghost" disabled={busy} onClick={() => setEditing(true)}>
            <Icon name="edit" size={16} />
            {t('Change amount')}
          </button>
          {!admin ? (
            <button
              className="btn ghost"
              disabled={busy || wait !== null}
              onClick={onRemind}
              title={
                wait
                  ? t('You can remind again at {time}', { time: formatTime(wait.toISOString()) })
                  : undefined
              }
              data-testid="io-remind"
            >
              <Icon name="bell" size={16} />
              {wait
                ? t('Remind again at {time}', { time: formatTime(wait.toISOString()) })
                : t('Remind again')}
            </button>
          ) : null}
        </>
      )}
    </Row>
  );
}

function Row({
  o,
  extra,
  reminded = false,
  children,
}: {
  o: IngOrder;
  extra?: string;
  reminded?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={reminded ? 'io-row reminded' : 'io-row'}
      id={`io-${o.id}`}
      data-testid="ing-order"
    >
      <div className="io-what">
        <b>{o.ingredient.name}</b>
        <span className="io-qty">
          {t('{n} packs', { n: o.quantity })} · {o.ingredient.packQuantity} {o.ingredient.packUnit}
          {o.packPrice !== null && o.packPrice !== undefined
            ? ` · ${won(o.packPrice * o.quantity)}`
            : ''}
        </span>
        <span className="muted small">
          {t('Asked by {name}', { name: o.requestedBy?.name ?? t('someone') })} ·{' '}
          {formatDate(o.createdAt.slice(0, 10))} {formatTime(o.createdAt)}
          {o.note ? ` · “${o.note}”` : ''}
        </span>
        {extra ? (
          <span className={reminded ? 'small io-reminded' : 'muted small'}>{extra}</span>
        ) : null}
      </div>
      <div className="io-act">{children}</div>
    </div>
  );
}
