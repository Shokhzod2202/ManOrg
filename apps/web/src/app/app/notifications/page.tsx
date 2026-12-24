'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../lib/toast';
import { Empty, ErrorBox, Loading, PageHead } from '../../../components/ui';
import { formatDate, formatTime, post, type Schemas, today } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { refreshApi, useApi } from '../../../lib/use-api';
import { flagText, t } from '../../../lib/i18n';
import { emojiOf } from '../../../components/tasks/task-feedback';

type N = Schemas['Notification'];

const TEXT: Record<string, string> = {
  'task.assigned': 'You have a new task.',
  'task.completed': 'A task was finished with a photo.',
  'task.overdue': 'A task was not done on time.',
  'task.reaction': 'Someone reacted to your task.',
  'task.comment': 'New comment on a task.',
  'application.created': 'Someone applied to join.',
  'supplier.disconnected': 'A store disconnected from you. Old orders and payments stay.',
  'ingredient.ordered': 'An ingredient order was requested.',
  'ingredient.fulfilled': 'An ingredient order was bought.',
  'ingredient.arrived': 'An ingredient arrived and is ready to use.',
  'ingredient.changed': 'An ingredient order’s amount was changed.',
  'ingredient.reminder': 'Reminder: an ingredient order is still not bought.',
  'ingredient.due': 'An ingredient is due to be ordered today.',
  'order.edited': 'An order was changed.',
  'order.placed': 'A store placed an order.',
  'order.change_requested': 'A store asked to change an order.',
  'output.dispute': 'A teammate logged a different number for your team.',
  'output.nothing': 'An employee logged that they made nothing.',
  'output.dispute_decided': 'Your team’s output was decided.',
  'punch.change_decided': 'Your shift correction was decided.',
  'punch.flagged': 'A shift needs a look (red flag).',
  'punch.outside': 'A punch was pressed outside the bakery.',
  'payment.submitted': 'A store confirmed a payment.',
  'payment.approved': 'Your payment was approved.',
  'payment.rejected': 'Your payment was not approved.',
  'payment.reversed': 'A payment was reversed.',
  // Decided 2026-12-24 (owner): a logged payment counts at once; the store is only told.
  'payment.logged': 'Your supplier logged a payment. It counts in your balance now.',
  'payment.confirmed': 'A store confirmed a payment you logged.',
  'payment.disputed': 'A store did not confirm a payment you logged.',
  'settlement.closed': 'A settlement period was closed.',
  'delivery.completed': 'A delivery is waiting for your confirmation.',
  'delivery.change_requested': 'A store asked to change a delivery.',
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
function notificationPage(n: N): string {
  const p = n.payload as Record<string, unknown>;
  const area = n.type.split('.')[0];
  if (n.type === 'application.created') return '/app/people#applications';
  if (area === 'application') return '/app';
  if (n.type === 'punch.change_decided') return '/app/shifts';
  if (area === 'delivery') {
    if (n.type === 'delivery.change_requested') return '/app/deliveries?changes=1';
    return p.deliveryDate ? `/app/deliveries?date=${String(p.deliveryDate)}` : '/app/deliveries';
  }
  // Decided 2026-12-04: reactions and comments open the done task, at its day.
  if (area === 'task' && p.taskId && p.date)
    return `/app/tasks?done=${String(p.date)}#task-${String(p.taskId)}`;
  if (area === 'ingredient' && p.ingredientOrderId)
    return `/app/ingredient-orders#io-${String(p.ingredientOrderId)}`;
  const pages: Record<string, string> = {
    task: '/app/tasks',
    punch: '/app/shifts',
    ingredient: '/app/ingredient-orders',
    order: '/app/orders',
    output: '/app/output',
    payment: '/app/finance',
    settlement: '/app/finance',
  };
  return pages[area ?? ''] ?? '/app';
}

/**
 * Decided 2026-11-30: say exactly who did what, in one short sentence: the contractor, the
 * person and the delivery day, from the details the server looked up. Without them, the general
 * sentence.
 */
function noticeTitle(n: N): string {
  const d = n.details;
  const p = n.payload as Record<string, unknown>;
  const date = d?.deliveryDate ? formatDate(d.deliveryDate) : null;
  const c = d?.contractor ?? null;
  const v = { contractor: c ?? '', date: date ?? '', who: d?.by ?? '', item: d?.item ?? '' };
  switch (n.type) {
    case 'application.created':
      if (p.kind === 'contractor' && c) return t('{contractor} applied to order from you.', v);
      if (d?.by || p.name)
        return t('{who} applied to join as an employee.', { who: d?.by ?? String(p.name) });
      break;
    case 'order.placed':
      if (c && date) return t('{contractor} placed an order for {date}.', v);
      break;
    case 'order.change_requested':
      if (c && date) return t('{contractor} asked to change the order for {date}.', v);
      break;
    case 'order.edited':
      if (c && date) return t('The order of {contractor} for {date} was changed.', v);
      if (date) return t('The order for {date} was changed.', v);
      break;
    case 'order.change_accepted':
      if (d?.item) return t('Order change accepted: {item}.', v);
      break;
    case 'order.change_rejected':
      if (d?.item) return t('Order change not accepted: {item}.', v);
      break;
    case 'delivery.change_requested':
      if (c && date) return t('{contractor} asked to change the delivery of {date}.', v);
      break;
    case 'delivery.change_approved':
      if (date) return t('Your change to the delivery of {date} was approved.', v);
      break;
    case 'delivery.change_rejected':
      if (date) return t('Your change to the delivery of {date} was not approved.', v);
      break;
    case 'delivery.completed':
      if (date) return t('Delivery for {date} is waiting for your confirmation.', v);
      break;
    case 'payment.submitted':
      if (c) return t('{contractor} confirmed a payment.', v);
      break;
    case 'payment.confirmed':
      if (c) return t('{contractor} confirmed a payment you logged.', v);
      break;
    case 'payment.disputed':
      if (c) return t('{contractor} did not confirm a payment you logged.', v);
      break;
    case 'task.assigned':
      if (d?.item) return t('New task: {item}', v);
      break;
    case 'task.overdue':
      if (d?.item && p.dueDate)
        return t('Not done by {date}: {item}', {
          date: formatDate(String(p.dueDate)),
          item: d.item,
        });
      break;
    case 'output.nothing':
      // Decided 2026-12-03.
      if (d?.by && p.date)
        return t('{who} logged that they made nothing on {date}.', {
          who: d.by,
          date: formatDate(String(p.date)),
        });
      break;
    case 'task.completed':
      // Decided 2026-12-02: work they did on their own, logged with a photo.
      if (d?.item && d.by && p.voluntary) return t('{who} did on their own: {item}', v);
      if (d?.item && d.by) return t('{who} finished the task: {item}', v);
      break;
    case 'task.reaction':
      if (d?.item && d.by)
        return t('{who} reacted {emoji} to {item}', { ...v, emoji: emojiOf(p.reaction) });
      break;
    case 'task.comment':
      if (d?.item && d.by) return t('{who} commented on {item}', v);
      break;
    case 'ingredient.ordered':
      if (d?.item && d.by) return t('{who} asked to order {item}.', v);
      break;
    case 'ingredient.fulfilled':
      if (d?.item) return t('{item} was bought.', v);
      break;
    // Decided 2026-12-16 (owner): sent to the whole bakery when someone checks it in.
    case 'ingredient.arrived':
      if (d?.item)
        return t('{item} arrived: {n} packs, ready to use.', {
          ...v,
          n: String(p.quantity ?? ''),
        });
      break;
    case 'ingredient.changed':
      if (d?.item && d.by)
        return t('{who} changed {item} to {n} packs.', { ...v, n: String(p.quantity ?? '') });
      break;
    case 'ingredient.reminder':
      if (d?.item && d.by) return t('{who} reminds you: {item} is still not bought.', v);
      break;
    case 'payment.logged':
      if (p.withdrawn)
        return t('Your supplier withdrew a payment. It no longer counts in your balance.');
      if (p.edited) return t('Your supplier changed a payment. It counts in your balance now.');
      break;
  }
  return t(TEXT[n.type] ?? n.type);
}

/** "for Tue 1 Dec · by Aziz": what the title does not already say. */
function byLine(n: N, title: string): string {
  const d = n.details;
  if (!d) return '';
  const parts = [
    d.contractor && !title.includes(d.contractor) && n.type !== 'application.created'
      ? d.contractor
      : null,
    d.deliveryDate && !title.includes(formatDate(d.deliveryDate))
      ? t('for {date}', { date: formatDate(d.deliveryDate) })
      : null,
    d.by && !title.includes(d.by) ? t('by {name}', { name: d.by }) : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

/** The specifics people need at a glance, for the notices that carry them. */
function detail(n: N): string {
  const p = n.payload as Record<string, unknown>;
  if (n.type === 'application.created') return '';
  if (n.type === 'task.overdue')
    return p.forAll
      ? t('for everyone')
      : t('for {name}', { name: ((p.names as string[] | undefined) ?? []).join(', ') });
  if (n.type === 'punch.flagged')
    return `${String(p.name ?? '')}, ${String(p.date ?? '')}: ${t(String(p.message ?? ''))}`;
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
  if (n.type === 'task.comment' && p.text) return `“${String(p.text)}”`;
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
            aria-label={`${noticeTitle(n)} · ${t('Open')}`}
          >
            {isRead(n) ? <span>{noticeTitle(n)}</span> : <b>{noticeTitle(n)}</b>}
            {[detail(n), byLine(n, noticeTitle(n))].filter(Boolean).length ? (
              <>
                <br />
                <span>{[detail(n), byLine(n, noticeTitle(n))].filter(Boolean).join(' · ')}</span>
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
