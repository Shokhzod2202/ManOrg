'use client';

import { Empty, ErrorBox, Loading, PageHead } from '../../../components/ui';
import { formatDate, formatTime, post, type Schemas } from '../../../lib/api';
import { useApi } from '../../../lib/use-api';
import { flagText, t } from '../../../lib/i18n';

type N = Schemas['Notification'];

const TEXT: Record<string, string> = {
  'task.assigned': 'You have a new task.',
  'task.completed': 'A task was finished with a photo.',
  'application.created': 'Someone applied to join.',
  'ingredient.ordered': 'An ingredient order was requested.',
  'ingredient.fulfilled': 'An ingredient order was bought.',
  'ingredient.due': 'An ingredient is due to be ordered today.',
  'order.edited': 'An order was changed.',
  'order.placed': 'A contractor placed an order.',
  'punch.change_decided': 'Your shift correction was decided.',
  'punch.flagged': 'A shift needs a look (red flag).',
  'punch.outside': 'A punch was pressed outside the bakery.',
  'payment.submitted': 'A contractor confirmed a payment.',
  'payment.approved': 'Your payment was approved.',
  'payment.rejected': 'Your payment was not approved.',
  'payment.reversed': 'A payment was reversed.',
  'settlement.closed': 'A settlement period was closed.',
  'delivery.completed': 'A delivery is waiting for your confirmation.',
  'delivery.change_requested': 'A contractor asked to change a delivery.',
  'delivery.approx_time_changed': 'The delivery time changed.',
  'delivery.change_approved': 'Your delivery change was approved.',
  'delivery.change_rejected': 'Your delivery change was not approved.',
  'order.change_accepted': 'Your order change was accepted.',
  'order.change_rejected': 'Your order change was not accepted.',
  'application.approved': 'Your application was approved.',
  'application.rejected': 'Your application was not approved.',
};

/** The specifics people need at a glance, for the notices that carry them. */
function detail(n: N): string {
  const p = n.payload as Record<string, unknown>;
  if (n.type === 'punch.flagged')
    return `${String(p.name ?? '')}, ${String(p.date ?? '')}: ${t(String(p.message ?? ''))}`;
  if (n.type === 'task.assigned' && p.title) return String(p.title);
  if (n.type === 'punch.outside')
    return `${String(p.name ?? '')}: ${flagText({
      code: 'OUTSIDE_BAKERY',
      action: String(p.action ?? ''),
      distanceM: p.distanceM == null ? null : Number(p.distanceM),
      message: '',
    })}`;
  if (n.type.startsWith('payment.') && p.amount !== undefined)
    return `${t('{amount} won', { amount: Number(p.amount).toLocaleString() })}${p.reason ? ` · ${String(p.reason)}` : ''}`;
  if (n.type === 'settlement.closed') return `${String(p.startDate)} – ${String(p.endDate)}`;
  if (n.type === 'ingredient.due' && p.name) return String(p.name);
  if (n.type === 'delivery.completed' && p.deliveryDate)
    return t('Delivery for {date}', { date: formatDate(String(p.deliveryDate)) });
  return '';
}

export default function NotificationsPage() {
  const { data, error, loading, reload } = useApi<{ items: N[] }>('/notifications', 60_000);
  async function read(id: string) {
    await post(`/notifications/${id}/read`).catch(() => undefined);
    reload();
  }
  return (
    <div className="page">
      <PageHead title={t('Notifications')} />
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      {data && !data.items.length ? <Empty>{t('No notifications.')}</Empty> : null}
      {data?.items.map((n) => (
        <div
          key={n.id}
          className="card"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: n.readAt ? '#fff' : 'var(--soft)',
          }}
        >
          <span>
            <b>{t(TEXT[n.type] ?? n.type)}</b>
            {detail(n) ? (
              <>
                <br />
                <span>{detail(n)}</span>
              </>
            ) : null}
            <br />
            <span className="muted small">
              {formatDate(n.createdAt.slice(0, 10))} {formatTime(n.createdAt)}
            </span>
          </span>
          {!n.readAt ? (
            <button className="btn ghost" onClick={() => read(n.id)}>
              {t('Mark read')}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
