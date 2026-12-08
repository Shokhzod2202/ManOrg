'use client';
import Link from 'next/link';
import { type Delivery } from './receive';
import { ErrorNote } from './ui';
import { get, post } from '../lib/api';
import { count, seoulDate, shortDate } from '../lib/format';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-07 (owner): a supplier may ask the store to approve each delivery (DEL-5). The
 * store's admins see every delivery waiting for that, with what came, and approve it here. A
 * supplier that does not ask gets its deliveries confirmed when it completes them.
 */
export function ToApprove() {
  const list = useLoad(async () => {
    const r = await get<{ items: Delivery[] }>(
      // Up to 31 days ahead too: a supplier may complete a delivery before its day.
      `/deliveries?from=${seoulDate(-31)}&to=${seoulDate(31)}&status=completed`,
    );
    return r.items
      .filter((d) => d.status === 'completed' && d.id)
      .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  });
  const act = useAction();
  const waiting = list.data ?? [];
  if (!waiting.length && !act.error) return null;

  const approve = async (id: string) => {
    const ok = await act.run(() => post(`/deliveries/${id}/confirm`));
    if (ok !== undefined) await list.reload();
  };

  return (
    <section className="card stack notice-card" data-testid="to-approve">
      <div>
        <h2 style={{ margin: 0 }}>{t('Deliveries to approve')}</h2>
        <span className="muted small">
          {t('Check what came, then approve. It is then recorded.')}
        </span>
      </div>
      <div className="list" style={{ padding: 0 }}>
        {waiting.map((d) => (
          <div key={d.id} className="list-row" data-testid="approve-row">
            <span className="grow">
              <b>
                <Link href={`/app/distributors/${d.provider.id}`}>{d.provider.name}</Link>
              </b>
              <span className="muted small">
                {shortDate(d.deliveryDate)} · {count(d.lines.length, 'item')}
                {d.lines.length
                  ? ` · ${d.lines
                      .slice(0, 3)
                      .map((l) => `${l.productName} ${l.deliveredQuantity}`)
                      .join(', ')}${d.lines.length > 3 ? '…' : ''}`
                  : ''}
              </span>
            </span>
            <button
              type="button"
              disabled={act.busy}
              onClick={() => void approve(d.id as string)}
              data-testid="approve"
            >
              {t('Approve')}
            </button>
          </div>
        ))}
      </div>
      <ErrorNote error={act.error} />
    </section>
  );
}
