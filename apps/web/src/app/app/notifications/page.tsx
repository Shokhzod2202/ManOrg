'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../lib/toast';
import { Empty, ErrorBox, Loading, PageHead } from '../../../components/ui';
import { formatDate, formatTime, post, type Schemas, today } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { refreshApi, useApi } from '../../../lib/use-api';
import { flagText, t } from '../../../lib/i18n';
import { noticePage, noticeWords } from '../../../lib/notice-words';
import { emojiOf } from '../../../components/tasks/task-feedback';

type N = Schemas['Notification'];

const noticeTitle = (n: N) => noticeWords(n, { t, formatDate, emojiOf });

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
    router.push(noticePage(n));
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
