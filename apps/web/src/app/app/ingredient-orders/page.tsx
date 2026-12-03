'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Empty, ErrorBox, Icon, Loading, PageHead } from '../../../components/ui';
import { type ApiError, formatDate, formatTime, post, type Schemas } from '../../../lib/api';
import { t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import { useApi } from '../../../lib/use-api';

type IngOrder = Schemas['IngredientOrder'];

const won = (n: number) => `₩${n.toLocaleString('en-US')}`;
const DONE_SHOWN = 30;

/**
 * Decided 2026-12-03: ingredient orders have their own page (in More), apart from Tasks. Three
 * steps (ING-5, ING-6): to buy, grouped by where it is bought; bought, waiting to be checked on
 * arrival; and the latest checked ones.
 */
export default function IngredientOrdersPage() {
  const { admin } = useSession();
  const { data, error, loading, reload } = useApi<{ items: IngOrder[] }>(
    '/ingredient-orders',
    60_000,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const items = data?.items ?? [];
  const toBuy = items.filter((o) => o.status === 'requested');
  const bought = items.filter((o) => o.status === 'fulfilled');
  const checked = items.filter((o) => o.status === 'checked').slice(0, DONE_SHOWN);
  const shops = [...new Set(toBuy.map((o) => o.ingredient.source))].sort((a, b) =>
    a.localeCompare(b),
  );

  async function act(id: string, step: 'fulfil' | 'check') {
    setBusy(id);
    setErr(null);
    try {
      await post(`/ingredient-orders/${id}/${step}`);
      reload();
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <PageHead
        title="Ingredient orders"
        sub={admin ? undefined : t('The ingredients you asked for.')}
      >
        <Link href="/app/ingredients" className="btn ghost">
          <Icon name="ingredients" size={18} />
          {t('Order an ingredient')}
        </Link>
      </PageHead>
      <ErrorBox error={error ?? err} onRetry={reload} />
      {loading && !data ? <Loading /> : null}
      {data && !toBuy.length && !bought.length ? (
        <Empty>{t('Nothing to buy or check. New ingredient orders appear here.')}</Empty>
      ) : null}

      {toBuy.length ? (
        <section className="stack" data-testid="ing-to-buy">
          <h2 className="io-step">
            <span className="io-step-n">1</span>
            {t('To buy')}
            <span className="pill warn">{toBuy.length}</span>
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
                  <Row key={o.id} o={o}>
                    {admin ? (
                      <button
                        className="btn"
                        disabled={busy !== null}
                        onClick={() => void act(o.id, 'fulfil')}
                      >
                        {t('Bought')}
                      </button>
                    ) : (
                      <span className="pill">{t('Requested')}</span>
                    )}
                  </Row>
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
                {admin ? (
                  <button
                    className="btn ghost"
                    disabled={busy !== null}
                    onClick={() => void act(o.id, 'check')}
                  >
                    <Icon name="check" size={16} />
                    {t('Arrived and checked')}
                  </button>
                ) : (
                  <span className="pill ok">{t('Bought')}</span>
                )}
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

function Row({ o, extra, children }: { o: IngOrder; extra?: string; children: React.ReactNode }) {
  return (
    <div className="io-row" data-testid="ing-order">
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
          {formatDate(o.createdAt.slice(0, 10))}
          {o.note ? ` · “${o.note}”` : ''}
        </span>
        {extra ? <span className="muted small">{extra}</span> : null}
      </div>
      <div className="io-act">{children}</div>
    </div>
  );
}
