'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../lib/toast';
import { Empty, ErrorBox, Loading, PageHead } from '../../../components/ui';
import { formatDate, formatTime, post, type Schemas, today } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { refreshApi, useApi } from '../../../lib/use-api';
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
  'order.change_requested': 'A contractor asked to change an order.',
  'output.dispute': 'A teammate logged a different number for your team.',
  'output.dispute_decided': 'Your team’s output was decided.',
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

/**
 * Decided 2026-11-29: each notice opens the page where it is acted on, in its own organization
 * (the app switches to it first). An application opens the Applications card with Approve.
 */
export function notificationPage(n: N): string {
  const p = n.payload as Record<string, unknown>;
  const area = n.type.split('.')[0];
  if (n.type === 'application.created') return '/app/people#applications';
  if (area === 'application') return '/app';
  if (n.type === 'punch.change_decided') return '/app/shifts';
  if (area === 'delivery') {
    if (n.type === 'delivery.change_requested') return '/app/deliveries?changes=1';
    return p.deliveryDate ? `/app/deliveries?date=${String(p.deliveryDate)}` : '/app/deliveries';
  }
  const pages: Record<string, string> = {
    task: '/app/tasks',
    punch: '/app/shifts',
    ingredient: '/app/tasks',
    order: '/app/orders',
    output: '/app/output',
    payment: '/app/finance',
    settlement: '/app/finance',
  };
  return pages[area ?? ''] ?? '/app';
}

/** The specifics people need at a glance, for the notices that carry them. */
function detail(n: N): string {
  const p = n.payload as Record<string, unknown>;
  if (n.type === 'application.created' && p.name)
    return `${String(p.name)} · ${p.kind === 'contractor' ? t('Contractor') : t('Employee')}`;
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
  const { me, membership, chooseOrg } = useSession();
  const router = useRouter();
  const orgName = (id: string | null) =>
    me?.memberships.find((m) => m.organization.id === id)?.organization.name ?? null;
  const several = new Set(data?.items.map((n) => n.organizationId).filter(Boolean)).size > 1;
  // Decided 2026-11-30: an envelope switch on each notice (read / unread, like e-mail), and one
  // button for all.
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const isRead = (n: N) => flipped[n.id] ?? Boolean(n.readAt);
  async function toggle(n: N) {
    const read = isRead(n);
    setFlipped({ ...flipped, [n.id]: !read });
    try {
      await post(`/notifications/${n.id}/${read ? 'unread' : 'read'}`);
    } catch {
      setFlipped({ ...flipped, [n.id]: read });
    }
    refreshApi('/notifications');
  }
  async function readAll() {
    const res = await post<{ marked: number }>('/notifications/read-all').catch(() => null);
    if (!res) return;
    // Shown read at once, before the list reloads.
    setFlipped(Object.fromEntries((data?.items ?? []).map((n) => [n.id, true])));
    refreshApi('/notifications');
    toast.ok(t('All notifications marked read'));
  }
  const unreadCount = (data?.items ?? []).filter((n) => !isRead(n)).length;
  async function open(n: N) {
    if (!n.readAt)
      await post(`/notifications/${n.id}/read`, undefined, { quiet: true }).catch(() => undefined);
    refreshApi('/notifications');
    const member = me?.memberships.some(
      (m) => m.status === 'active' && m.organization.id === n.organizationId,
    );
    if (n.organizationId && member && n.organizationId !== membership?.organization.id) {
      chooseOrg(n.organizationId);
    }
    router.push(notificationPage(n));
  }
  return (
    <div className="page">
      <PageHead title={t('Notifications')}>
        {unreadCount ? (
          <button
            type="button"
            className="btn ghost small-btn"
            data-testid="read-all"
            onClick={() => void readAll()}
          >
            <EnvelopeIcon open /> {t('Mark all read')} ({unreadCount})
          </button>
        ) : null}
      </PageHead>
      {loading && !data ? <Loading /> : null}
      <ErrorBox error={error} onRetry={reload} />
      {data && !data.items.length ? <Empty>{t('No notifications.')}</Empty> : null}
      {data?.items.map((n) => (
        <div
          key={n.id}
          className="card notice-card"
          data-testid="notification"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: isRead(n) ? 'var(--card, #fff)' : 'var(--soft)',
          }}
        >
          <button
            type="button"
            className="notice-open"
            onClick={() => void open(n)}
            aria-label={`${t(TEXT[n.type] ?? n.type)} · ${t('Open')}`}
          >
            {isRead(n) ? (
              <span>{t(TEXT[n.type] ?? n.type)}</span>
            ) : (
              <b>{t(TEXT[n.type] ?? n.type)}</b>
            )}
            {detail(n) ? (
              <>
                <br />
                <span>{detail(n)}</span>
              </>
            ) : null}
            <br />
            <span className="muted small">
              {formatDate(today('Asia/Seoul', 0, new Date(n.createdAt)))} {formatTime(n.createdAt)}
              {several && orgName(n.organizationId) ? ` · ${orgName(n.organizationId)}` : ''}
            </span>
          </button>
          <span className="row" style={{ gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="icon-btn envelope"
              data-testid="read-switch"
              aria-pressed={isRead(n)}
              title={isRead(n) ? t('Mark as unread') : t('Mark as read')}
              aria-label={isRead(n) ? t('Mark as unread') : t('Mark as read')}
              onClick={() => void toggle(n)}
            >
              {/* Like e-mail: an unread notice offers the open envelope, a read one the closed. */}
              <EnvelopeIcon open={!isRead(n)} />
            </button>
            <span aria-hidden className="muted" style={{ fontSize: 20 }}>
              ›
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** A closed envelope (mark unread) or an open one (mark read). */
function EnvelopeIcon({ open }: { open?: boolean }) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {open ? (
        <>
          <path d="M3 10.5 12 4l9 6.5V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
          <path d="m3 10.5 9 6 9-6" />
        </>
      ) : (
        <>
          <rect x="3" y="5" width="18" height="14" rx="1.5" />
          <path d="m3.5 6 8.5 7 8.5-7" />
        </>
      )}
    </svg>
  );
}
