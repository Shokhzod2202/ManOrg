'use client';
import { useRouter } from 'next/navigation';
import { Icon } from '../../../components/icons';
import { Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { BAKERY_APP_URL, useSession } from '../../../lib/session';
import { useLoad } from '../../../lib/use-load';

interface Notice {
  id: string;
  organizationId: string | null;
  type: string;
  payload: Record<string, unknown>;
  details: { contractor?: string | null; by?: string | null; item?: string | null } | null;
  readAt: string | null;
  createdAt: string;
}

/** The same notices as the Bakery app's bell, in plain words. */
const TEXT: Record<string, string> = {
  'task.assigned': 'You have a new task.',
  'task.completed': 'A task was finished with a photo.',
  'task.overdue': 'A task was not done on time.',
  'task.reaction': 'Someone reacted to your task.',
  'task.comment': 'New comment on a task.',
  'application.created': 'Someone applied to join.',
  'application.approved': 'Your application was approved.',
  'application.rejected': 'Your application was not approved.',
  'store.joined': 'A store connected through your join link.',
  'order.placed': 'A store placed an order.',
  'order.edited': 'An order was changed.',
  'order.change_requested': 'A store asked to change an order.',
  'order.change_accepted': 'Your order change was accepted.',
  'order.change_rejected': 'Your order change was not accepted.',
  'delivery.completed': 'A delivery is waiting for your confirmation.',
  'delivery.change_requested': 'A store asked to change a delivery.',
  'delivery.approx_time_changed': 'The delivery time changed.',
  'delivery.change_approved': 'Your delivery change was approved.',
  'delivery.change_rejected': 'Your delivery change was not approved.',
  'payment.submitted': 'A store confirmed a payment.',
  'payment.approved': 'Your payment was approved.',
  'payment.rejected': 'Your payment was not approved.',
  'payment.reversed': 'A payment was reversed.',
  'payment.logged': 'Your supplier logged a payment. Confirm it in Payments.',
  'payment.confirmed': 'A store confirmed a payment you logged.',
  'payment.disputed': 'A store did not confirm a payment you logged.',
  'settlement.closed': 'A settlement period was closed.',
  'punch.change_decided': 'Your shift correction was decided.',
  'punch.flagged': 'A shift needs a look.',
};

/** Where a notice is acted on in this app; bakery-side notices open the Bakery app. */
function pageOf(n: Notice, bakeryOrg: boolean): string {
  const area = n.type.split('.')[0] ?? '';
  if (bakeryOrg) return `${BAKERY_APP_URL}/app/notifications?org=${n.organizationId ?? ''}`;
  const pages: Record<string, string> = {
    task: '/app/tasks',
    punch: '/app/shifts',
    order: '/app/orders',
    delivery: '/app/orders',
    payment: '/app/payments',
    settlement: '/app/payments',
    application: '/app/staff',
    store: '/app/customers',
  };
  return pages[area] ?? '/app';
}

function when(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  });
}

export default function Notifications() {
  const { orgs, org, chooseOrg } = useSession();
  const router = useRouter();
  const state = useLoad(() => get<{ items: Notice[] }>('/notifications', { org: null }));
  const orgOf = (id: string | null) => orgs.find((m) => m.organization.id === id) ?? null;
  const unread = (state.data?.items ?? []).filter((n) => !n.readAt).length;

  async function readAll() {
    await post('/notifications/read-all', undefined, { org: null }).catch(() => undefined);
    void state.reload();
  }

  async function open(n: Notice) {
    if (!n.readAt)
      await post(`/notifications/${n.id}/read`, undefined, { org: null }).catch(() => undefined);
    const m = orgOf(n.organizationId);
    const bakeryOrg = m?.organization.type === 'provider';
    const href = pageOf(n, bakeryOrg);
    if (bakeryOrg) {
      window.location.href = href;
      return;
    }
    if (m && m.organization.id !== org?.organization.id) chooseOrg(m.organization.id);
    router.push(href);
  }

  return (
    <div className="stack">
      <PageHead
        title="Notifications"
        sub={unread ? `${unread} unread` : undefined}
        actions={
          unread ? (
            <button className="ghost" onClick={() => void readAll()}>
              <Icon name="check" size={18} /> Mark all read
            </button>
          ) : null
        }
      />
      <Loaded state={state} empty="No notifications yet." isEmpty={(d) => d.items.length === 0}>
        {(d) => (
          <div className="list">
            {d.items.map((n) => {
              const name = orgOf(n.organizationId)?.organization.name;
              const extra = [n.details?.contractor, n.details?.item, n.details?.by]
                .filter(Boolean)
                .join(' · ');
              return (
                <button
                  key={n.id}
                  type="button"
                  className={`list-row notice-row${n.readAt ? '' : ' unread'}`}
                  onClick={() => void open(n)}
                >
                  <span className="ico">
                    <Icon name="bell" />
                  </span>
                  <span className="grow">
                    <b>{TEXT[n.type] ?? n.type}</b>
                    {extra ? <span className="small">{extra}</span> : null}
                    <span className="muted small">
                      {when(n.createdAt)}
                      {name ? ` · ${name}` : ''}
                    </span>
                  </span>
                  {n.readAt ? null : <span className="dot" aria-label="Unread" />}
                </button>
              );
            })}
          </div>
        )}
      </Loaded>
    </div>
  );
}
