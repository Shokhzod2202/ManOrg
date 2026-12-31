'use client';
import Link from 'next/link';
import { Icon } from '../../../components/icons';
import { PickupOrders } from '../../../components/pickup-orders';
import { Loaded } from '../../../components/ui';
import { get } from '../../../lib/api';
import { seoulDate, dayMonth, won } from '../../../lib/format';
import { intl, t } from '../../../lib/i18n';
import { owed, STATUS } from '../../../lib/status';
import type { Purchase } from '../../../lib/types';
import { useLoad } from '../../../lib/use-load';

/**
 * MANUAL C3 (CL-18): every purchase, newest first, in all stores. One that still needs something
 * (a transfer to send, a pass to show) is on top.
 */
export default function Purchases() {
  const state = useLoad(() => get<{ purchases: Purchase[] }>('/client/purchases'));
  return (
    <div className="stack">
      <header className="top">
        <h1>{t('Transfers')}</h1>
      </header>
      <PickupOrders />
      <Loaded
        state={state}
        isEmpty={(d) => d.purchases.length === 0}
        empty={t('No purchases yet. What you pay for in the app shows here, with its receipt.')}
      >
        {({ purchases }) => {
          const open = (p: Purchase) => p.status === 'pending_payment' || p.status === 'paid';
          const list = [...purchases.filter(open), ...purchases.filter((p) => !open(p))];
          return (
            <div className="list" data-testid="purchase-list">
              {list.map((p) => {
                const due = owed(p, seoulDate());
                return (
                  <Link
                    key={p.id}
                    href={`/app/purchases/${p.id}`}
                    className="list-row"
                    data-testid="purchase-row"
                  >
                    <Icon name="receipt" />
                    <span className="grow">
                      <strong>{p.store.name}</strong>
                      <span className="muted small">
                        {' '}
                        ·{' '}
                        {new Date(p.orderedAt).toLocaleDateString(intl(), {
                          day: 'numeric',
                          month: 'short',
                          timeZone: 'Asia/Seoul',
                        })}
                      </span>
                      <span className={`pill ${due?.overdue ? 'bad' : STATUS[p.status].pill}`}>
                        {due
                          ? t('Pay by {day}', { day: dayMonth(due.payBy) })
                          : t(STATUS[p.status].label)}
                      </span>
                    </span>
                    <strong>{won(p.total)}</strong>
                  </Link>
                );
              })}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
