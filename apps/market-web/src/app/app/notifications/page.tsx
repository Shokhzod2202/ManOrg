'use client';
import { useRouter } from 'next/navigation';
import { Icon } from '../../../components/icons';
import { Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { BAKERY_APP_URL, useSession } from '../../../lib/session';
import { useLoad } from '../../../lib/use-load';
import { intl, mark, t } from '../../../lib/i18n';
import { localDate } from '../../../lib/dates';
import { shortDate } from '../../../lib/format';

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
  'task.assigned': mark('You have a new task.'),
  'task.completed': mark('A task was finished with a photo.'),
  'task.overdue': mark('A task was not done on time.'),
  'task.reaction': mark('Someone reacted to your task.'),
  'task.comment': mark('New comment on a task.'),
  'application.created': mark('Someone applied to join.'),
  'application.approved': mark('Your application was approved.'),
  'application.rejected': mark('Your application was not approved.'),
  'order.placed': mark('A store placed an order.'),
  'order.edited': mark('An order was changed.'),
  'order.change_requested': mark('A store asked to change an order.'),
  'order.change_accepted': mark('Your order change was accepted.'),
  'order.change_rejected': mark('Your order change was not accepted.'),
  'delivery.completed': mark('A delivery is waiting for your confirmation.'),
  'delivery.change_requested': mark('A store asked to change a delivery.'),
  'delivery.approx_time_changed': mark('The delivery time changed.'),
  'delivery.change_approved': mark('Your delivery change was approved.'),
  'delivery.change_rejected': mark('Your delivery change was not approved.'),
  'payment.submitted': mark('A store confirmed a payment.'),
  'payment.approved': mark('Your payment was approved.'),
  'payment.rejected': mark('Your payment was not approved.'),
  'payment.reversed': mark('A payment was reversed.'),
  'payment.logged': mark('Your supplier logged a payment. Confirm it in Payments.'),
  'payment.confirmed': mark('A store confirmed a payment you logged.'),
  'payment.disputed': mark('A store did not confirm a payment you logged.'),
  'settlement.closed': mark('A settlement period was closed.'),
  'punch.change_decided': mark('Your shift correction was decided.'),
  'punch.flagged': mark('A shift needs a look.'),
  'chat.message': mark('New message from {partnerName}.'),
  // Decided 2026-12-10 (owner): Handheld checkout notices.
  'checkout.transfer': mark('A client sent a transfer to check.'),
  'checkout.refund_request': mark('A client asked for a refund.'),
  'checkout.chat_message': mark('New message from {clientName}.'),
  'partner.details.request': mark('{partnerName} asked to change their business details.'),
  // Decided 2026-12-11 (owner): stock notices said "stock.expiring" and opened Today.
  'stock.expiring': mark('{item} expires on {expiresOn}.'),
  'stock.expired': mark('{item} has expired ({expiresOn}).'),
  'stock.receive_needed': mark('A delivery from {supplier} needs items chosen to go into stock.'),
  'stock.count_submitted': mark('A stock count is waiting for your approval.'),
  'stock.count_approved': mark('Your stock count was approved.'),
  'stock.count_rejected': mark('Your stock count was not approved.'),
  'order.confirmed': mark('Your order was confirmed.'),
  'partner.details.decided': mark('{partnerName} answered your change of business details.'),
};

/** A store's request to buy (or the supplier's answer to it), not a person joining the staff. */
const storeRequest = (n: Notice, member: boolean) =>
  n.payload.kind === 'contractor' ||
  // Answers sent before the kind was added: from a supplier the store is not a member of.
  (n.type !== 'application.created' && n.payload.kind === undefined && !member);

/** The words for a notice; a store's request reads as one, not as someone joining. */
function textOf(n: Notice, member: boolean): string {
  if (n.type.startsWith('application.') && storeRequest(n, member)) {
    if (n.type === 'application.created') {
      return typeof n.payload.name === 'string' && n.payload.name
        ? t('{name} asked to buy from you.', { name: n.payload.name })
        : t('A store asked to buy from you.');
    }
    return n.type === 'application.approved'
      ? t('A supplier approved your store.')
      : t('A supplier did not approve your store.');
  }
  return t(TEXT[n.type] ?? n.type, {
    partnerName: String(n.payload.partnerName ?? ''),
    clientName: String(n.payload.clientName ?? ''),
    item: String(n.payload.item ?? ''),
    supplier: String(n.payload.supplier ?? ''),
    expiresOn: typeof n.payload.expiresOn === 'string' ? shortDate(n.payload.expiresOn) : '',
  });
}

/** Where a notice is acted on in this app; bakery-side notices open the Bakery app. */
function pageOf(n: Notice, bakeryOrg: boolean, seller: boolean, member: boolean): string {
  const area = n.type.split('.')[0] ?? '';
  if (bakeryOrg) return `${BAKERY_APP_URL}/app/notifications?org=${n.organizationId ?? ''}`;
  // Decided 2026-12-08 (owner): a store asking to buy opens Stores, where it is approved; the
  // supplier's answer opens Suppliers. Only people joining the staff open Staff.
  if (area === 'application' && storeRequest(n, member)) {
    return n.type === 'application.created' && seller ? '/app/customers' : '/app/distributors';
  }
  // Decided 2026-12-08: chat and shared documents open on the partner's page.
  const partner = typeof n.payload.partnerId === 'string' ? n.payload.partnerId : null;
  if (partner && (area === 'chat' || area === 'partner')) {
    const tab = area === 'chat' ? 'chat' : 'documents';
    return seller
      ? `/app/customers/${partner}?tab=${tab}`
      : `/app/distributors/${partner}?tab=${tab}`;
  }
  // Decided 2026-12-10 (owner): checkout notices open the matching Handheld checkout tab.
  if (area === 'checkout') {
    if (n.type === 'checkout.chat_message' && typeof n.payload.userId === 'string') {
      return `/app/checkout?tab=messages&client=${n.payload.userId}`;
    }
    return n.type === 'checkout.refund_request'
      ? '/app/checkout?tab=refunds'
      : '/app/checkout?tab=transfers';
  }
  // Expiring stock opens the Expiring list; a count waiting opens Approve.
  if (area === 'stock') {
    // Decided 2026-12-11 (owner): the delivery is taken in from Invoices.
    if (n.type === 'stock.receive_needed') return '/app/invoices';
    return n.type === 'stock.count_submitted'
      ? '/app/inventory?view=approve'
      : n.type === 'stock.count_approved' || n.type === 'stock.count_rejected'
        ? '/app/inventory'
        : '/app/inventory?view=expiring';
  }
  const pages: Record<string, string> = {
    task: '/app/tasks',
    punch: '/app/shifts',
    // Decided 2026-12-08 (owner): a store's orders and deliveries are on Invoices.
    order: seller ? '/app/orders' : '/app/invoices',
    delivery: seller ? '/app/orders' : '/app/invoices',
    payment: '/app/payments',
    settlement: '/app/payments',
    application: '/app/staff',
  };
  if (n.type !== 'application.created' && area === 'application') return '/app';
  return pages[area] ?? '/app';
}

function when(iso: string): string {
  return localDate(new Date(iso), intl(), {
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
    const href = pageOf(n, bakeryOrg, m?.organization.type === 'distributor', Boolean(m));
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
        title={t('Notifications')}
        sub={unread ? t('{unread} unread', { unread }) : undefined}
        actions={
          unread ? (
            <button className="ghost" onClick={() => void readAll()}>
              <Icon name="check" size={18} /> {t('Mark all read')}
            </button>
          ) : null
        }
      />
      <Loaded
        state={state}
        empty={t('No notifications yet.')}
        isEmpty={(d) => d.items.length === 0}
      >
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
                    <b>{textOf(n, Boolean(orgOf(n.organizationId)))}</b>
                    {(n.type === 'chat.message' || n.type === 'checkout.chat_message') &&
                    typeof n.payload.preview === 'string' ? (
                      <span className="small">{n.payload.preview}</span>
                    ) : null}
                    {extra ? <span className="small">{extra}</span> : null}
                    <span className="muted small">
                      {when(n.createdAt)}
                      {name ? ` · ${name}` : ''}
                    </span>
                  </span>
                  {n.readAt ? null : <span className="dot" aria-label={t('Unread')} />}
                </button>
              );
            })}
          </div>
        )}
      </Loaded>
    </div>
  );
}
