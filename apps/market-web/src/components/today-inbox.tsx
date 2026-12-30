'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import { intl, mark, t } from '../lib/i18n';
import { runsStore, useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';
import { NOTICE_EVENT } from '../lib/notices';
import { Icon } from './icons';

/**
 * Decided 2026-12-11 (owner): on every organization's Today, next to the title, an "Actions
 * needed" field that opens into everything waiting for this person's decision (from
 * `GET /actions`, so a line goes away once anyone handles it), and a 💬 button that opens the
 * conversations with connected organizations' admins and, for a store, its clients.
 */

export type ActionKind =
  | 'deliveries.approve'
  | 'deliveries.correction'
  | 'orders.change'
  | 'payments.review'
  | 'payments.confirm'
  | 'stores.request'
  | 'staff.application'
  | 'shifts.correction'
  | 'details.change'
  | 'stock.count'
  | 'checkout.transfer'
  | 'checkout.coupon'
  | 'checkout.refund';
interface Group {
  kind: ActionKind;
  count: number;
  since: string;
  names: string[];
}
interface PartnerChat {
  partnerId: string;
  partnerName: string;
  unread: number;
  /** Not connected: the store's page, or the shared list, this chat is on. */
  manualSupplierId?: string | null;
  sharedListId?: string | null;
  last: { body: string; photo: boolean; mine: boolean; createdAt: string } | null;
}
const chatHref = (c: PartnerChat, seller: boolean) =>
  c.manualSupplierId
    ? `/app/suppliers/own/${c.manualSupplierId}/order?tab=chat`
    : c.sharedListId
      ? `/app/customers/shared/${c.sharedListId}?tab=chat`
      : seller
        ? `/app/customers/${c.partnerId}?tab=chat`
        : `/app/distributors/${c.partnerId}?tab=chat`;
interface ClientChat {
  userId: string;
  clientName: string;
  unread: number;
  last: { body: string; mine: boolean; createdAt: string };
}

const LABEL: Record<ActionKind, [string, string]> = {
  'deliveries.approve': [mark('Deliveries to approve'), '📦'],
  'deliveries.correction': [mark('Delivery corrections to answer'), '✏️'],
  'orders.change': [mark('Order changes to answer'), '📝'],
  'payments.review': [mark('Payments to approve'), '💳'],
  'payments.confirm': [mark('Payments to confirm'), '💳'],
  'stores.request': [mark('Stores asking to buy from you'), '🏪'],
  'staff.application': [mark('People asking to join'), '🙋'],
  'shifts.correction': [mark('Shift corrections to decide'), '🕘'],
  'details.change': [mark('Business detail changes'), '🧾'],
  'stock.count': [mark('Stock counts to approve'), '🔢'],
  'checkout.transfer': [mark('Transfers to check'), '🏦'],
  'checkout.coupon': [mark('Coupon purchases to confirm'), '🎟️'],
  'checkout.refund': [mark('Refund requests'), '↩️'],
};

function hrefOf(kind: ActionKind, seller: boolean): string {
  switch (kind) {
    case 'deliveries.approve':
      return '/app/invoices';
    case 'deliveries.correction':
      return seller ? '/app/orders' : '/app/invoices';
    case 'orders.change':
      return '/app/orders';
    case 'payments.review':
    case 'payments.confirm':
      return '/app/payments';
    case 'stores.request':
    case 'details.change':
      return '/app/customers';
    case 'staff.application':
      return '/app/staff';
    case 'shifts.correction':
      return '/app/shifts';
    case 'stock.count':
      return '/app/inventory?view=approve';
    case 'checkout.refund':
      return '/app/checkout?tab=refunds';
    default:
      return '/app/checkout?tab=transfers';
  }
}

/** "3 hours ago", in the chosen language. */
function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const f = new Intl.RelativeTimeFormat(intl(), { numeric: 'auto' });
  if (s < 60) return f.format(0, 'minute');
  if (s < 3600) return f.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return f.format(-Math.round(s / 3600), 'hour');
  return f.format(-Math.round(s / 86400), 'day');
}

/** The lists read again every minute and whenever a notice arrives. */
function useFresh(reload: () => Promise<unknown>) {
  useEffect(() => {
    const again = () => void reload();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') again();
    }, 60_000);
    window.addEventListener(NOTICE_EVENT, again);
    return () => {
      clearInterval(timer);
      window.removeEventListener(NOTICE_EVENT, again);
    };
  }, [reload]);
}

export function TodayInbox() {
  const { org } = useSession();
  const seller = org?.organization.type === 'distributor';
  const [open, setOpen] = useState<'actions' | 'chat' | null>(null);
  const actions = useLoad(() => get<{ items: Group[]; total: number }>('/actions'));
  // Partner chats are for admins and Managers; staff's screens do not ask for them (issue 141).
  const partnerChats = runsStore(org);
  const chats = useLoad(async () => {
    const [partners, clients] = await Promise.all([
      partnerChats
        ? get<{ items: PartnerChat[] }>('/market/chats').catch(() => ({ items: [] }))
        : { items: [] as PartnerChat[] },
      seller
        ? { items: [] as ClientChat[] }
        : get<{ items: ClientChat[] }>('/checkout/chats').catch(() => ({ items: [] })),
    ]);
    return { partners: partners.items, clients: clients.items };
  }, [seller, partnerChats]);
  useFresh(actions.reload);
  useFresh(chats.reload);

  const total = actions.data?.total ?? 0;
  const unread =
    (chats.data?.partners.reduce((n, c) => n + c.unread, 0) ?? 0) +
    (chats.data?.clients.reduce((n, c) => n + c.unread, 0) ?? 0);
  const canChat = Boolean(chats.data && (chats.data.partners.length || chats.data.clients.length));
  const toggle = (p: 'actions' | 'chat') => setOpen(open === p ? null : p);

  return (
    <>
      <div className="inbox-bar">
        <button
          type="button"
          className={`inbox-actions${total ? ' due' : ''}${open === 'actions' ? ' on' : ''}`}
          aria-expanded={open === 'actions'}
          onClick={() => toggle('actions')}
          data-testid="actions-needed"
        >
          <span className="inbox-actions-text">
            <b>{t('Actions needed')}</b>
            <span>
              {actions.data
                ? total
                  ? t('{n} waiting for you', { n: total })
                  : t('All clear')
                : actions.error
                  ? '—'
                  : '…'}
            </span>
          </span>
          {total ? (
            <span className="inbox-count" data-testid="actions-count">
              {total > 99 ? '99+' : total}
            </span>
          ) : actions.data ? (
            <span className="inbox-ok" aria-hidden="true">
              <Icon name="check" size={16} />
            </span>
          ) : null}
        </button>
        {canChat ? (
          <button
            type="button"
            className={`inbox-chat${open === 'chat' ? ' on' : ''}`}
            aria-expanded={open === 'chat'}
            aria-label={unread ? t('Chats, {n} unread', { n: unread }) : t('Chats')}
            onClick={() => toggle('chat')}
            data-testid="today-chat"
          >
            <span aria-hidden="true">💬</span>
            {unread ? <span className="inbox-dot">{unread > 9 ? '9+' : unread}</span> : null}
          </button>
        ) : null}
      </div>
      {open === 'actions' ? (
        <section className="inbox-panel" data-testid="actions-panel">
          {actions.data?.items.length ? (
            <div className="inbox-list">
              {actions.data.items.map((g, i) => {
                const [label, emoji] = LABEL[g.kind];
                return (
                  <Link
                    key={g.kind}
                    href={hrefOf(g.kind, seller)}
                    className="inbox-row"
                    style={{ animationDelay: `${i * 40}ms` }}
                    data-testid={`action-${g.kind}`}
                  >
                    <span className="inbox-emoji" aria-hidden="true">
                      {emoji}
                    </span>
                    <span className="grow">
                      <b>{t(label)}</b>
                      <span className="muted small">
                        {[g.names.join(', '), ago(g.since)].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <span className="inbox-n">{g.count}</span>
                    <Icon name="right" size={18} />
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="empty">
              {actions.error ? actions.error : t('Nothing is waiting for you. All clear.')}
            </div>
          )}
        </section>
      ) : null}
      {open === 'chat' && chats.data ? (
        <section className="inbox-panel" data-testid="chat-panel">
          <div className="inbox-list">
            {chats.data.partners.map((c, i) => (
              <Link
                key={c.partnerId}
                href={chatHref(c, seller)}
                className="inbox-row"
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <span className="inbox-avatar" aria-hidden="true">
                  {c.partnerName.slice(0, 1).toUpperCase()}
                </span>
                <span className="grow">
                  <b>{c.partnerName}</b>
                  <span className="muted small inbox-last">
                    {c.last
                      ? `${c.last.mine ? `${t('You')}: ` : ''}${c.last.photo && !c.last.body ? t('Photo') : c.last.body}`
                      : t('Admins · start a chat')}
                  </span>
                </span>
                {c.unread ? <span className="inbox-n hot">{c.unread}</span> : null}
              </Link>
            ))}
            {chats.data.clients.length ? <div className="inbox-sep">{t('Clients')}</div> : null}
            {chats.data.clients.map((c) => (
              <Link
                key={c.userId}
                href={`/app/checkout?tab=messages&client=${c.userId}`}
                className="inbox-row"
              >
                <span className="inbox-avatar client" aria-hidden="true">
                  {c.clientName.slice(0, 1).toUpperCase()}
                </span>
                <span className="grow">
                  <b>{c.clientName}</b>
                  <span className="muted small inbox-last">
                    {`${c.last.mine ? `${t('You')}: ` : ''}${c.last.body}`}
                  </span>
                </span>
                {c.unread ? <span className="inbox-n hot">{c.unread}</span> : null}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
