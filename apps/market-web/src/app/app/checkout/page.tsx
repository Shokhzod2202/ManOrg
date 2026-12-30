'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { BankSmsSection } from '../../../components/bank-sms-settings';
import { CallClient, ClientPhonesProvider } from '../../../components/client-phone';
import { CouponPurchases } from '../../../components/coupon-purchases';
import { PayLaterList } from '../../../components/pay-later';
import { DepositDayView } from '../../../components/deposit-day';
import { JoinPoster } from '../../../components/join-poster';
import { SpeakerSetup } from '../../../components/speaker-setup';
import { TextChat } from '../../../components/text-chat';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { ApiError, get, patch, post, put } from '../../../lib/api';
import { shrinkPicture } from '../../../lib/picture-files';
import { count, seoulDate, shortDate, won } from '../../../lib/format';
import { intl, mark, t } from '../../../lib/i18n';
import { CLIENT_APP_URL } from '../../../lib/links';
import { runsStore, useSession } from '../../../lib/session';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';

/**
 * Decided 2026-12-09 (owner, docs/client/MANUAL.md section 8.2): Handheld checkout. Clients scan
 * and pay with their own phone; here the store approves transfers, sees purchases and clients,
 * and sets up the bank account, join link, menu, app prices, new products and coupons. Staff see
 * Transfers and Purchases; admins see everything.
 */

interface Line {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  scaleLabel: string | null;
}
interface Purchase {
  id: string;
  receiptNo: string;
  /** staff: the buyer works at this store (decided 2026-12-10). */
  client: { userId: string; name: string; staff?: boolean };
  status: string;
  total: number;
  itemCount: number;
  couponAmount: number;
  transferAmount: number;
  orderedAt: string | null;
  sentAt: string | null;
  paidAt: string | null;
  checkedAt: string | null;
  autoApproved: boolean;
  transferCheckedAt: string | null;
  smsReceived?: boolean;
  nameMismatch?: boolean;
  amountDiffers?: boolean;
  smsDepositAmount?: number | null;
  reviewedBy: string | null;
  rejectReason: string | null;
  refundedAt: string | null;
  refundedBy: string | null;
  refundReason: string | null;
  pass: { usedAt: string | null; usedBy: string | null } | null;
  proof?: Proof | null;
  senderName?: string | null;
  lines: Line[];
}
/** Decided 2026-12-10 (owner): the client's transfer screenshot or receipt. */
interface Proof {
  url: string;
  type: string;
}
interface CouponOrder {
  id: string;
  receiptNo: string;
  price: number;
  value: number;
  status: string;
  sentAt: string | null;
  autoApproved: boolean;
  smsReceived?: boolean;
  nameMismatch?: boolean;
  amountDiffers?: boolean;
  smsDepositAmount?: number | null;
  proof?: Proof | null;
  senderName?: string | null;
  client?: { userId: string; name: string };
}

type Tab = 'today' | 'payments' | 'clients' | 'setup';
type Sub =
  | 'purchases'
  | 'coupons'
  | 'later'
  | 'sms'
  | 'clients'
  | 'messages'
  | 'refunds'
  | 'account'
  | 'offers'
  | 'menu'
  | 'prices'
  | 'unregistered';

/**
 * Decided 2026-12-24 (owner, Handheld checkout upgrade): 10 tabs become 4. Staff get Today,
 * Payments → Purchases and Clients → Messages, as before; the rest is for admins. The server
 * still checks every request. Decided 2026-12-26 (owner): a Manager also has coupons, clients, the
 * menu, app prices and unknown barcodes; the bank account, bank SMS, coupon offers and refunds
 * stay with admins.
 */
type Who = 'everyone' | 'manager' | 'admin';
const TABS: { id: Tab; label: string; who: Who }[] = [
  { id: 'today', label: mark('Today'), who: 'everyone' },
  { id: 'payments', label: mark('Payments'), who: 'everyone' },
  { id: 'clients', label: mark('Clients'), who: 'everyone' },
  { id: 'setup', label: mark('Setup'), who: 'manager' },
];
const SUBS: Record<Tab, { id: Sub; label: string; who: Who }[]> = {
  today: [],
  payments: [
    { id: 'purchases', label: mark('Purchases'), who: 'everyone' },
    { id: 'coupons', label: mark('Coupons'), who: 'manager' },
    { id: 'later', label: mark('Pay later'), who: 'admin' },
    { id: 'sms', label: mark('Bank SMS'), who: 'admin' },
  ],
  clients: [
    { id: 'clients', label: mark('Clients'), who: 'manager' },
    { id: 'messages', label: mark('Messages'), who: 'everyone' },
    { id: 'refunds', label: mark('Refunds'), who: 'admin' },
  ],
  setup: [
    { id: 'account', label: mark('Bank and auto-confirm'), who: 'admin' },
    { id: 'offers', label: mark('Coupon offers'), who: 'admin' },
    { id: 'menu', label: mark('Menu'), who: 'manager' },
    { id: 'prices', label: mark('App prices'), who: 'manager' },
    { id: 'unregistered', label: mark('Unknown barcodes'), who: 'manager' },
  ],
};
/** Old ?tab= links (notifications, bookmarks) keep working. */
const LEGACY: Record<string, [Tab, Sub?]> = {
  transfers: ['today'],
  messages: ['clients', 'messages'],
  purchases: ['payments', 'purchases'],
  refunds: ['clients', 'refunds'],
  menu: ['setup', 'menu'],
  prices: ['setup', 'prices'],
  coupons: ['payments', 'coupons'],
  unregistered: ['setup', 'unregistered'],
};

/** Decided 2026-12-24 (owner): Paid is green and Cancelled is grey, so they never look alike. */
const STATUS_PILL: Record<string, string> = {
  paid: 'ok',
  checked: 'ok',
  approved: 'ok',
  pending_payment: 'grey',
  cancelled: 'grey',
  rejected: 'bad',
  refunded: 'bad',
};

const STATUS: Record<string, string> = {
  pending_payment: mark('Waiting for transfer'),
  paid: mark('Paid'),
  checked: mark('Paid · checked out'),
  rejected: mark('Rejected'),
  cancelled: mark('Cancelled'),
  refunded: mark('Refunded'),
  approved: mark('Approved'),
};

const time = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(intl(), {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Seoul',
      })
    : '';

export default function CheckoutPage() {
  return (
    <Suspense>
      <Checkout />
    </Suspense>
  );
}

function Checkout() {
  const { org } = useSession();
  const admin = org?.role === 'admin';
  /** Admins and Managers. `admin` alone guards money and settings. */
  const runs = runsStore(org);
  const may = (who: Who) => who === 'everyone' || admin || (who === 'manager' && runs);
  const params = useSearchParams();
  const router = useRouter();
  const tabs = TABS.filter((x) => may(x.who));
  const asked = params.get('tab') ?? '';
  const legacy = LEGACY[asked];
  const tab: Tab = legacy ? legacy[0] : tabs.some((x) => x.id === asked) ? (asked as Tab) : 'today';
  const subs = SUBS[tab].filter((x) => may(x.who));
  const askedSub = legacy?.[1] ?? params.get('sub');
  const sub: Sub | undefined = subs.find((x) => x.id === askedSub)?.id ?? subs[0]?.id;
  const summary = useLoad(
    () =>
      get<{
        waiting: number;
        notChecked: number;
        ready: boolean;
        refundRequests?: number;
        unreadMessages?: number;
        payLater?: { on: boolean; owing: number; overdue: number };
      }>('/checkout/summary'),
    [tab, sub],
  );
  const glance = useLoad(
    () =>
      runs
        ? get<{ open?: { toGlance: number; onHold: number } }>(
            '/checkout/coupon-orders?filter=to_glance',
          )
        : Promise.resolve(null),
    [tab, sub, runs],
  );
  const go = (id: Tab, next?: Sub) =>
    router.replace(`/app/checkout?tab=${id}${next ? `&sub=${next}` : ''}`, { scroll: false });
  const s = summary.data;
  // Decided 2026-12-30: Pay later has its place once the store turned it on, or while someone owes.
  const later = s?.payLater;
  const shownSubs = subs.filter(
    (x) => x.id !== 'later' || sub === 'later' || !!later?.on || !!later?.owing,
  );
  const toGlance = glance.data?.open?.toGlance ?? 0;
  const badge = (id: Tab | Sub): number => {
    if (!s) return 0;
    if (id === 'today') return s.waiting + toGlance;
    if (id === 'clients') return (s.unreadMessages ?? 0) + (admin ? (s.refundRequests ?? 0) : 0);
    if (id === 'messages') return s.unreadMessages ?? 0;
    if (id === 'refunds') return s.refundRequests ?? 0;
    if (id === 'later') return admin ? (later?.overdue ?? 0) : 0;
    if (id === 'payments') return toGlance + (admin ? (later?.overdue ?? 0) : 0);
    if (id === 'coupons') return toGlance;
    return 0;
  };
  const reload = () => {
    void summary.reload();
    void glance.reload();
  };

  return (
    <ClientPhonesProvider admin={runs}>
      <div className="stack">
        <PageHead
          title={t('Handheld checkout')}
          sub={t('Clients scan and pay with their phone, then show a QR code. Check it in Scan.')}
        />
        {admin && s && !s.ready ? (
          <div className="notice row between" data-testid="checkout-not-ready">
            <span>{t('Add your bank account so clients can pay by transfer.')}</span>
            <button type="button" onClick={() => go('setup', 'account')}>
              {t('Set up')}
            </button>
          </div>
        ) : null}
        <div className="co-tabs co-tabs-4" role="tablist">
          {tabs.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={tab === x.id}
              className={tab === x.id ? 'co-tab on' : 'co-tab'}
              onClick={() => go(x.id)}
              data-testid={`co-tab-${x.id}`}
            >
              <span className="co-tab-label">{t(x.label)}</span>
              {badge(x.id) ? <span className="badge-count">{badge(x.id)}</span> : null}
            </button>
          ))}
        </div>
        {shownSubs.length > 1 ? (
          <div className="seg co-sub" role="tablist">
            {shownSubs.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={sub === x.id}
                className={sub === x.id ? 'on' : ''}
                onClick={() => go(tab, x.id)}
                data-testid={`co-sub-${x.id}`}
              >
                {t(x.label)}
                {badge(x.id) ? <span className="badge-count">{badge(x.id)}</span> : null}
              </button>
            ))}
          </div>
        ) : null}
        {tab === 'today' ? (
          <TodayTab
            admin={admin}
            runs={runs}
            waiting={s?.waiting ?? 0}
            toGlance={toGlance}
            refunds={admin ? (s?.refundRequests ?? 0) : 0}
            unread={s?.unreadMessages ?? 0}
            overdue={admin ? (later?.overdue ?? 0) : 0}
            go={go}
            onChange={reload}
          />
        ) : null}
        {tab === 'payments' && sub === 'purchases' ? <Purchases admin={admin} /> : null}
        {tab === 'payments' && sub === 'coupons' ? <CouponPurchases onChange={reload} /> : null}
        {tab === 'payments' && sub === 'later' ? (
          <PayLaterList onChange={reload} onToCheck={() => go('today')} />
        ) : null}
        {tab === 'payments' && sub === 'sms' ? <DepositDayView /> : null}
        {tab === 'clients' && sub === 'clients' ? <Clients admin={admin} /> : null}
        {tab === 'clients' && sub === 'messages' ? <Messages onRead={reload} /> : null}
        {tab === 'clients' && sub === 'refunds' ? <RefundRequests onChange={reload} /> : null}
        {tab === 'setup' && sub === 'account' ? (
          <>
            <Setup onSaved={reload} />
            <BankSmsSection />
          </>
        ) : null}
        {tab === 'setup' && sub === 'offers' ? <Coupons /> : null}
        {tab === 'setup' && sub === 'menu' ? <Menu /> : null}
        {tab === 'setup' && sub === 'prices' ? <Prices /> : null}
        {tab === 'setup' && sub === 'unregistered' ? <UnregisteredScans /> : null}
      </div>
    </ClientPhonesProvider>
  );
}

/**
 * Decided 2026-12-24 (owner): the page opens on Today: the day's money, then only what needs a
 * person, each with a way to it, then the transfers to check.
 */
function TodayTab({
  admin,
  runs,
  waiting,
  toGlance,
  refunds,
  unread,
  overdue,
  go,
  onChange,
}: {
  admin: boolean;
  /** Admins and Managers. */
  runs: boolean;
  waiting: number;
  toGlance: number;
  refunds: number;
  unread: number;
  /** Pay later purchases past their day (admins). */
  overdue: number;
  go: (tab: Tab, sub?: Sub) => void;
  onChange: () => void;
}) {
  const day = seoulDate();
  const purchases = useLoad(
    () => get<{ purchases: Purchase[] }>(`/checkout/purchases?day=${day}`),
    [day],
  );
  const coupons = useLoad(
    () =>
      runs
        ? get<{ summary?: { bought: number; received: number } }>(
            `/checkout/coupon-orders?period=day&day=${day}`,
          )
        : Promise.resolve(null),
    [day, runs],
  );
  const paid = (purchases.data?.purchases ?? []).filter(
    (p) => p.status === 'paid' || p.status === 'checked',
  );
  const byTransfer = paid.reduce((n, p) => n + (p.transferAmount ?? 0), 0);
  const bySms = paid.filter((p) => p.transferAmount && p.autoApproved).length;
  const withTransfer = paid.filter((p) => p.transferAmount).length;
  const needs: { key: string; n: number; label: string; to: () => void }[] = [
    {
      key: 'transfers',
      n: waiting,
      label: t('Transfers to check'),
      to: () => document.getElementById('co-to-check')?.scrollIntoView({ block: 'start' }),
    },
    ...(runs
      ? [
          {
            key: 'glance',
            n: toGlance,
            label: t('Coupons to glance at'),
            to: () => go('payments', 'coupons'),
          },
        ]
      : []),
    ...(admin
      ? [
          {
            key: 'refunds',
            n: refunds,
            label: t('Refund requests'),
            to: () => go('clients', 'refunds'),
          },
          {
            key: 'later',
            n: overdue,
            label: t('Pay later, past their day'),
            to: () => go('payments', 'later'),
          },
        ]
      : []),
    {
      key: 'messages',
      n: unread,
      label: t('Unread messages'),
      to: () => go('clients', 'messages'),
    },
  ].filter((x) => x.n > 0);
  return (
    <div className="stack" data-testid="co-today">
      <div className="co-money" data-testid="co-today-money">
        <div>
          <b>{won(byTransfer)}</b>
          <span className="muted small">{t('Received by transfer')}</span>
        </div>
        {runs ? (
          <div>
            <b>{won(coupons.data?.summary?.received ?? 0)}</b>
            <span className="muted small">
              {t('Coupons sold · {n}', { n: coupons.data?.summary?.bought ?? 0 })}
            </span>
          </div>
        ) : null}
        <div>
          <b>{t('{n} of {total}', { n: bySms, total: withTransfer })}</b>
          <span className="muted small">{t('Confirmed by bank SMS')}</span>
        </div>
      </div>
      <section className="card stack" data-testid="co-needs-you">
        <b>{t('Needs you')}</b>
        {needs.length ? (
          needs.map((x) => (
            <button
              key={x.key}
              type="button"
              className="list-row co-need"
              onClick={x.to}
              data-testid={`co-need-${x.key}`}
            >
              <span className="grow">{x.label}</span>
              <span className="badge-count">{x.n}</span>
              <span aria-hidden>›</span>
            </button>
          ))
        ) : (
          <span className="muted small" data-testid="co-needs-none">
            {t('Nothing needs you right now.')}
          </span>
        )}
      </section>
      <div id="co-to-check">
        <TransfersTab admin={admin} onChange={onChange} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// HC-6: transfers to approve
// ---------------------------------------------------------------------------------------------

/** Decided 2026-12-10 (owner): the sender name the client's bank shows, to find in the bank app. */
function SenderLine({ name }: { name?: string | null }) {
  if (!name) return null;
  return (
    <div className="sender-line" data-testid="sender-line">
      <span className="muted small">{t('Sent from')}</span>
      <b>{name}</b>
    </div>
  );
}

/** Low approved a deposit inside 10% of the order that was not the exact total. */
function AmountFlag({
  differs,
  paid,
  total,
}: {
  differs?: boolean;
  paid?: number | null;
  total?: number | null;
}) {
  if (!differs) return null;
  return (
    <span className="row wrap" style={{ gap: 6 }} data-testid="amount-differs">
      <span className="pill warn">{t('Amount differs')}</span>
      {paid != null && total != null ? (
        <span className="muted small">
          {t('Deposit {paid} · order {total}', { paid: won(paid), total: won(total) })}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Decided 2026-12-10 (owner): the transfer proof next to the amount, so staff compare it with
 * the bank app before approving. Tap to see it full size.
 */
function ProofView({ proof }: { proof?: Proof | null }) {
  if (!proof) {
    return (
      <span className="muted small" data-testid="no-proof">
        {t('No screenshot: this transfer is checked by name and amount.')}
      </span>
    );
  }
  const pdf = proof.type === 'application/pdf';
  return (
    <a
      className="proof-view"
      href={proof.url}
      target="_blank"
      rel="noreferrer"
      data-testid="transfer-proof"
    >
      {pdf ? <span className="proof-view-pdf">PDF</span> : <img src={proof.url} alt="" />}
      <span>
        <b>{t('Transfer screenshot')}</b>
        <span className="muted small">{t('Tap to see it full size')}</span>
      </span>
    </a>
  );
}

/** Decided 2026-12-10 (owner): Transfers has "To check" and a day-by-day History. */
// ---------------------------------------------------------------------------------------------
// Messages with clients (decided 2026-12-10)
// ---------------------------------------------------------------------------------------------

interface ChatRow {
  userId: string;
  clientName: string;
  unread: number;
  last: { body: string; mine: boolean; createdAt: string };
}

/**
 * Decided 2026-12-10 (owner): staff who check transfers answer clients' messages. The list shows
 * every conversation, newest first, with unread counts; tap one to read and answer. A store can
 * also start one from a client's details (Clients).
 */
function Messages({ onRead }: { onRead: () => void }) {
  const params = useSearchParams();
  const router = useRouter();
  const open = params.get('client');
  const state = useLoad(() => get<{ items: ChatRow[] }>('/checkout/chats'), [open]);
  const reload = state.reload;
  useEffect(() => {
    if (open) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 15_000);
    return () => clearInterval(timer);
  }, [open, reload]);
  const go = (client: string | null) =>
    router.replace(`/app/checkout?tab=clients&sub=messages${client ? `&client=${client}` : ''}`, {
      scroll: false,
    });
  if (open) {
    const name =
      state.data?.items.find((c) => c.userId === open)?.clientName ?? params.get('name') ?? '';
    return (
      <div className="stack">
        <button type="button" className="link small" onClick={() => go(null)}>
          ‹ {t('All messages')}
        </button>
        <h2 style={{ margin: 0 }}>{name}</h2>
        <CallClient userId={open} />
        <TextChat
          url={`/checkout/chats/${open}/messages`}
          readUrl={`/checkout/chats/${open}/read`}
          otherName={name}
          onRead={onRead}
          empty={t('No messages yet. Write first: the client sees it in their app.')}
        />
      </div>
    );
  }
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.items.length}
      empty={t('No messages from clients yet. Clients write from the store page in their app.')}
    >
      {(d) => (
        <div className="list" data-testid="chat-list">
          {d.items.map((c) => (
            <button
              key={c.userId}
              type="button"
              className="list-row as-button"
              onClick={() => go(c.userId)}
              data-testid="chat-row"
            >
              <span className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
                <b>{c.clientName}</b>
                <span className="muted small chat-preview">
                  {c.last.mine ? `${t('You')}: ` : ''}
                  {c.last.body}
                </span>
              </span>
              <span className="muted small">{time(c.last.createdAt)}</span>
              {c.unread ? <span className="badge-count">{c.unread}</span> : null}
            </button>
          ))}
        </div>
      )}
    </Loaded>
  );
}

// ---------------------------------------------------------------------------------------------
// Refund requests from clients (decided 2026-12-10)
// ---------------------------------------------------------------------------------------------

interface RefundRequest {
  id: string;
  status: 'pending' | 'approved' | 'declined' | 'cancelled';
  reason: string;
  refundAccount: string | null;
  declineReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  purchase: Purchase;
}

const REFUND_FILTERS = [
  { id: 'pending', label: mark('Waiting') },
  { id: 'approved', label: mark('Approved') },
  { id: 'declined', label: mark('Declined') },
  { id: 'cancelled', label: mark('Cancelled') },
] as const;

/**
 * Decided 2026-12-10 (owner): admins see what clients asked to have refunded, with the purchase,
 * and approve (the usual refund) or decline with a reason the client sees.
 */
function RefundRequests({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState<(typeof REFUND_FILTERS)[number]['id']>('pending');
  const state = useLoad(
    () => get<{ requests: RefundRequest[] }>(`/checkout/refund-requests?status=${status}`),
    [status],
  );
  const act = useAction();
  const [declining, setDeclining] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const decide = async (r: RefundRequest, decision: 'approve' | 'decline') => {
    if (
      decision === 'approve' &&
      !window.confirm(
        r.purchase.transferAmount > 0
          ? t('Refund {amount}? Send the money back yourself to: {account}', {
              amount: won(r.purchase.transferAmount),
              account: r.refundAccount ?? '',
            })
          : t('Refund this purchase? The coupon amount goes back to the client.'),
      )
    ) {
      return;
    }
    const ok = await act.run(() =>
      post(`/checkout/refund-requests/${r.id}/decide`, {
        decision,
        ...(decision === 'decline' ? { reason: why.trim() } : {}),
      }),
    );
    if (ok) {
      setDeclining(null);
      setWhy('');
      await state.reload();
      onChange();
    }
  };
  return (
    <div className="stack">
      <div className="seg" role="tablist">
        {REFUND_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={status === f.id}
            className={status === f.id ? 'on' : ''}
            onClick={() => setStatus(f.id)}
            data-testid={`refund-filter-${f.id}`}
          >
            {t(f.label)}
          </button>
        ))}
      </div>
      <ErrorNote error={act.error} />
      <Loaded
        state={state}
        isEmpty={(d) => !d.requests.length}
        empty={status === 'pending' ? t('No refund requests are waiting.') : t('Nothing here yet.')}
      >
        {(d) => (
          <div className="stack">
            {d.requests.map((r) => (
              <div key={r.id} className="card stack" data-testid="refund-request">
                <div className="row between">
                  <div style={{ minWidth: 0 }}>
                    <b>{r.purchase.client.name}</b>
                    <CallClient userId={r.purchase.client.userId} />
                    <div className="muted small">
                      {t('Purchase {no}', { no: r.purchase.receiptNo })} ·{' '}
                      {t('asked {time}', { time: time(r.createdAt) })}
                    </div>
                  </div>
                  <b style={{ fontSize: 18 }}>{won(r.purchase.total)}</b>
                </div>
                <div className="notice">“{r.reason}”</div>
                <div className="muted small">
                  {r.purchase.lines
                    .map((l) => (l.scaleLabel ? l.name : `${l.name} × ${l.quantity}`))
                    .join(', ')}
                </div>
                {r.purchase.transferAmount > 0 ? (
                  <div className="sender-line">
                    <span className="muted small">
                      {t('Pay back {amount} to', { amount: won(r.purchase.transferAmount) })}
                    </span>
                    <b>{r.refundAccount ?? '—'}</b>
                  </div>
                ) : null}
                {r.purchase.couponAmount > 0 ? (
                  <span className="muted small">
                    {t('{amount} goes back to their coupons.', {
                      amount: won(r.purchase.couponAmount),
                    })}
                  </span>
                ) : null}
                {r.status !== 'pending' ? (
                  <span className="muted small">
                    {r.decidedBy
                      ? t('{name} decided at {time}', {
                          name: r.decidedBy,
                          time: time(r.decidedAt),
                        })
                      : time(r.decidedAt)}
                    {r.declineReason ? ` · “${r.declineReason}”` : ''}
                  </span>
                ) : declining === r.id ? (
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void decide(r, 'decline');
                    }}
                  >
                    <input
                      value={why}
                      maxLength={300}
                      autoFocus
                      placeholder={t('Why not? The client sees this.')}
                      onChange={(e) => setWhy(e.target.value)}
                      data-testid="refund-decline-reason"
                    />
                    <div className="row">
                      <button type="submit" disabled={act.busy || !why.trim()}>
                        {t('Decline')}
                      </button>
                      <button type="button" className="ghost" onClick={() => setDeclining(null)}>
                        {t('Back')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="row">
                    <button
                      type="button"
                      disabled={act.busy}
                      onClick={() => void decide(r, 'approve')}
                      data-testid="refund-approve"
                    >
                      {t('Refund')}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setDeclining(r.id);
                        setWhy('');
                      }}
                      data-testid="refund-decline"
                    >
                      {t('Decline')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Barcodes clients scanned that the store has not registered (decided 2026-12-12)
// ---------------------------------------------------------------------------------------------

interface UnregisteredScan {
  id: string;
  /** As the client's phone read it. */
  code: string;
  status: 'open' | 'registered' | 'dismissed';
  scanCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  read: {
    format: string | null;
    source: 'camera' | 'typed' | 'app' | null;
    forms: string[];
    serverForms: string[];
    sent: Record<string, string | number> | null;
    answer: { status: number | null; code: string | null; message: string | null } | null;
    /** Decided 2026-12-15 (owner): scanned in guest mode, with no account. */
    guest?: boolean;
  };
  photos: string[];
  lastShopper: { userId: string; name: string } | null;
  product: { id: string; name: string } | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

const SCAN_FILTERS = [
  { id: 'open', label: mark('To check') },
  { id: 'closed', label: mark('Done') },
] as const;

const SCAN_SOURCE: Record<string, string> = {
  camera: mark('Phone camera'),
  typed: mark('Typed by the client'),
  app: mark('Haydar Store app scanner'),
};

/**
 * Decided 2026-12-12 (owner: "enable the admin to turn on and off these unknown barcode
 * reports"): on by default. Off, clients' phones send nothing and the server keeps nothing; the
 * reports already here stay. Saves at once, keeping the rest of Setup as it is.
 */
function ReportsSwitch() {
  const state = useLoad(() => get<{ settings: Settings }>('/checkout/settings'));
  const act = useAction();
  const s = state.data?.settings;
  if (!s) return <ErrorNote error={state.error} />;
  const toggle = async (on: boolean) => {
    const ok = await act.run(() =>
      put('/checkout/settings', {
        bankName: s.bankName,
        accountNumber: s.accountNumber,
        accountHolder: s.accountHolder,
        autoApproveTransfers: s.autoApproveTransfers,
        passMinutes: s.passMinutes,
        unregisteredReports: on,
      }),
    );
    if (ok) await state.reload();
  };
  return (
    <div className="card">
      <label className="switch-row">
        <span>
          {t('Report unknown barcodes')}
          <span className="muted small co-switch-sub">
            {s.unregisteredReports
              ? t('On: when a client scans a barcode you do not have, their phone sends it here.')
              : t('Off: clients’ phones send nothing, and no new reports are kept.')}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={s.unregisteredReports}
          disabled={act.busy}
          onChange={(e) => void toggle(e.target.checked)}
          data-testid="unregistered-reports"
        />
      </label>
      <ErrorNote error={act.error} />
    </div>
  );
}

/**
 * Decided 2026-12-12 (owner: "send that message to the store's admin as a not registered
 * product … the admin then checks that product and registers it later"): when a client scans a
 * barcode the store does not have, their phone sends a report by itself. One report per barcode,
 * with how often it was scanned, a photo of the barcode and what the phone read and sent. Register
 * opens New product with the barcode filled in; Dismiss closes it (a new scan opens it again).
 */
function UnregisteredScans() {
  const [status, setStatus] = useState<(typeof SCAN_FILTERS)[number]['id']>('open');
  const state = useLoad(
    () => get<{ reports: UnregisteredScan[] }>(`/checkout/unregistered-scans?status=${status}`),
    [status],
  );
  const act = useAction();
  const [details, setDetails] = useState<string | null>(null);
  const dismiss = async (r: UnregisteredScan) => {
    if (
      !window.confirm(
        t('Close the report for barcode {code}? It opens again if a client scans it.', {
          code: r.code,
        }),
      )
    )
      return;
    if (await act.run(() => post(`/checkout/unregistered-scans/${r.id}/dismiss`)))
      await state.reload();
  };
  return (
    <div className="stack">
      <ReportsSwitch />
      <p className="muted small">
        {t(
          'Barcodes clients scanned that are not in your products. Clients were told to pay at the counter. Register the product so the next scan works.',
        )}
      </p>
      <div className="seg" role="tablist">
        {SCAN_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={status === f.id}
            className={status === f.id ? 'on' : ''}
            onClick={() => setStatus(f.id)}
            data-testid={`unregistered-filter-${f.id}`}
          >
            {t(f.label)}
          </button>
        ))}
      </div>
      <ErrorNote error={act.error} />
      <Loaded
        state={state}
        isEmpty={(d) => !d.reports.length}
        empty={status === 'open' ? t('No unknown barcodes to check.') : t('Nothing here yet.')}
      >
        {(d) => (
          <div className="stack">
            {d.reports.map((r) => (
              <div key={r.id} className="card stack" data-testid="unregistered-scan">
                <div className="row between" style={{ alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <b style={{ fontSize: 18, wordBreak: 'break-all' }}>{r.code}</b>
                    <div className="muted small">
                      {t('Scanned {count}', { count: count(r.scanCount, 'time') })} ·{' '}
                      {t('first {time}', { time: time(r.firstSeenAt) })} ·{' '}
                      {t('last {time}', { time: time(r.lastSeenAt) })}
                    </div>
                    {r.lastShopper?.name ? (
                      <div className="muted small">
                        {t('Last scanned by {name}', { name: r.lastShopper.name })}
                      </div>
                    ) : r.read.guest ? (
                      <div className="muted small">{t('Last scanned by a guest')}</div>
                    ) : null}
                  </div>
                </div>
                {r.photos.length ? (
                  <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                    {r.photos.map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        data-testid="unregistered-photo"
                      >
                        <img
                          src={url}
                          alt={t('Photo of barcode {code}', { code: r.code })}
                          style={{
                            height: 96,
                            maxWidth: 200,
                            objectFit: 'contain',
                            borderRadius: 8,
                          }}
                        />
                      </a>
                    ))}
                  </div>
                ) : (
                  <span className="muted small">{t('No photo of this barcode.')}</span>
                )}
                <button
                  type="button"
                  className="link small"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => setDetails(details === r.id ? null : r.id)}
                  aria-expanded={details === r.id}
                >
                  {details === r.id ? t('Hide what the phone read') : t('What the phone read')}
                </button>
                {details === r.id ? (
                  <dl
                    className="small stack"
                    style={{ gap: 4, margin: 0 }}
                    data-testid="unregistered-read"
                  >
                    <div>
                      <dt className="muted">{t('Read with')}</dt>
                      <dd style={{ margin: 0 }}>
                        {r.read.source ? t(SCAN_SOURCE[r.read.source] ?? r.read.source) : '—'}
                        {r.read.format ? ` · ${r.read.format}` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">{t('Looked up on the phone as')}</dt>
                      <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                        {r.read.forms.join(', ') || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">{t('Looked up on the server as')}</dt>
                      <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                        {r.read.serverForms.join(', ') || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">{t('Sent to the server')}</dt>
                      <dd style={{ margin: 0, wordBreak: 'break-all' }}>
                        {r.read.sent ? JSON.stringify(r.read.sent) : '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="muted">{t('Server answered')}</dt>
                      <dd style={{ margin: 0 }}>
                        {r.read.answer
                          ? [r.read.answer.status, r.read.answer.code, r.read.answer.message]
                              .filter((x) => x !== null && x !== '')
                              .join(' · ')
                          : '—'}
                      </dd>
                    </div>
                  </dl>
                ) : null}
                {r.status === 'open' ? (
                  <div className="row">
                    <Link
                      className="btn"
                      href={`/app/products?barcode=${encodeURIComponent(r.code)}`}
                      data-testid="unregistered-register"
                    >
                      {t('Register product')}
                    </Link>
                    <button
                      type="button"
                      className="ghost"
                      disabled={act.busy}
                      onClick={() => void dismiss(r)}
                      data-testid="unregistered-dismiss"
                    >
                      {t('Dismiss')}
                    </button>
                  </div>
                ) : (
                  <span className="muted small">
                    {r.status === 'registered'
                      ? t('Registered as {name}', { name: r.product?.name || r.code })
                      : r.resolvedBy
                        ? t('{name} dismissed it at {time}', {
                            name: r.resolvedBy,
                            time: time(r.resolvedAt),
                          })
                        : t('Dismissed {time}', { time: time(r.resolvedAt) })}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

function TransfersTab({ admin, onChange }: { admin: boolean; onChange: () => void }) {
  const [view, setView] = useState<'check' | 'history'>('check');
  return (
    <div className="stack">
      <div className="seg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'check'}
          className={view === 'check' ? 'on' : ''}
          onClick={() => setView('check')}
        >
          {t('To check')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'history'}
          className={view === 'history' ? 'on' : ''}
          onClick={() => setView('history')}
          data-testid="transfer-history-tab"
        >
          {t('History')}
        </button>
      </div>
      {view === 'check' ? (
        <Transfers onChange={onChange} />
      ) : (
        <TransferHistory admin={admin} onChange={onChange} />
      )}
    </div>
  );
}

interface HistoryItem {
  kind: 'purchase' | 'coupon';
  id: string;
  receiptNo: string;
  client: { userId: string; name: string };
  amount: number;
  total: number;
  status: string;
  sentAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectReason: string | null;
  autoApproved: boolean;
  transferCheckedAt: string | null;
  proof: Proof | null;
  senderName?: string | null;
  nameMismatch?: boolean;
  amountDiffers?: boolean;
  smsDepositAmount?: number | null;
}

/** YYYY-MM-DD plus n days, read as a calendar date. */
const shiftDay = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

function TransferHistory({ admin, onChange }: { admin: boolean; onChange: () => void }) {
  const today = seoulDate();
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const state = useLoad(
    () =>
      get<{
        day: string;
        items: HistoryItem[];
        summary: { waiting: number; approved: number; rejected: number; approvedAmount: number };
      }>(`/checkout/transfers/history?day=${day}`),
    [day],
  );
  const act = useAction();
  const reapprove = async (i: HistoryItem) => {
    const ok = await act.run(() =>
      post(`/checkout/${i.kind === 'purchase' ? 'purchases' : 'coupon-orders'}/${i.id}/reapprove`, {
        reason,
      }),
    );
    if (ok) {
      setOpen(null);
      setReason('');
      await state.reload();
      onChange();
    }
  };
  const statusPill = (i: HistoryItem) => {
    const cls =
      i.status === 'rejected' || i.status === 'refunded'
        ? 'bad'
        : i.status === 'pending_payment' || i.status === 'cancelled'
          ? 'grey'
          : 'ok';
    return <span className={`pill ${cls}`}>{t(STATUS[i.status] ?? i.status)}</span>;
  };
  return (
    <div className="stack">
      <div className="day-nav">
        <button
          type="button"
          className="ghost"
          aria-label={t('Day before')}
          onClick={() => setDay(shiftDay(day, -1))}
          data-testid="history-prev"
        >
          ‹
        </button>
        <input
          type="date"
          value={day}
          max={today}
          onChange={(e) => e.target.value && setDay(e.target.value)}
          data-testid="history-day"
        />
        <button
          type="button"
          className="ghost"
          aria-label={t('Day after')}
          disabled={day >= today}
          onClick={() => setDay(shiftDay(day, 1))}
          data-testid="history-next"
        >
          ›
        </button>
      </div>
      {day !== today ? (
        <button type="button" className="link small" onClick={() => setDay(today)}>
          {t('Back to today')}
        </button>
      ) : null}
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No transfers were sent on this day.')}
      >
        {(d) => (
          <div className="stack">
            <div className="hist-sum">
              <span>
                <b>{d.summary.approved}</b>
                <span className="muted small">{t('Approved')}</span>
              </span>
              <span>
                <b>{d.summary.rejected}</b>
                <span className="muted small">{t('Rejected')}</span>
              </span>
              <span>
                <b>{d.summary.waiting}</b>
                <span className="muted small">{t('Waiting')}</span>
              </span>
              <span>
                <b>{won(d.summary.approvedAmount)}</b>
                <span className="muted small">{t('Received')}</span>
              </span>
            </div>
            {d.items.map((i) => (
              <div key={i.id} className="card stack hist-row" data-testid="history-row">
                <div className="row between">
                  <div style={{ minWidth: 0 }}>
                    <b>{i.client.name}</b>
                    <CallClient userId={i.client.userId} />
                    <div className="muted small">
                      {i.kind === 'purchase'
                        ? t('Purchase {no}', { no: i.receiptNo })
                        : t('Coupon {value}', { value: won(i.total) })}{' '}
                      · {t('sent {time}', { time: time(i.sentAt) })}
                    </div>
                  </div>
                  <b style={{ fontSize: 18 }}>{won(i.amount)}</b>
                </div>
                <div className="row wrap" style={{ gap: 6 }}>
                  {statusPill(i)}
                  {i.autoApproved ? (
                    <span className="pill grey">
                      {i.transferCheckedAt
                        ? t('Automatic · checked')
                        : t('Automatic · not checked')}
                    </span>
                  ) : null}
                </div>
                {i.reviewedBy || i.rejectReason ? (
                  <span className="muted small">
                    {i.reviewedBy
                      ? t('{name} decided at {time}', {
                          name: i.reviewedBy,
                          time: time(i.reviewedAt),
                        })
                      : ''}
                    {i.rejectReason ? ` · “${i.rejectReason}”` : ''}
                  </span>
                ) : null}
                <SenderLine name={i.senderName} />
                {i.nameMismatch ? <span className="pill warn">{t('Name differs')}</span> : null}
                <AmountFlag differs={i.amountDiffers} paid={i.smsDepositAmount} total={i.amount} />
                <ProofView proof={i.proof} />
                {admin && i.status === 'rejected' ? (
                  open === i.id ? (
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void reapprove(i);
                      }}
                    >
                      <input
                        autoFocus
                        required
                        maxLength={300}
                        placeholder={t('Why? e.g. Rejected by mistake, the money is in the bank')}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        data-testid="reapprove-reason"
                      />
                      <div className="row">
                        <button disabled={act.busy} data-testid="reapprove-confirm">
                          {t('Approve now')}
                        </button>
                        <button type="button" className="ghost" onClick={() => setOpen(null)}>
                          {t('Back')}
                        </button>
                      </div>
                      <ErrorNote error={act.error} />
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setOpen(i.id);
                        setReason('');
                      }}
                      data-testid="reapprove"
                    >
                      {t('Approve after all')}
                    </button>
                  )
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Transfers({ onChange }: { onChange: () => void }) {
  const state = useLoad(() =>
    get<{
      purchases: Purchase[];
      couponOrders: CouponOrder[];
      notChecked: { purchases: Purchase[]; couponOrders: CouponOrder[] };
    }>('/checkout/transfers'),
  );
  const act = useAction();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const review = async (kind: 'purchases' | 'coupon-orders', id: string, decision: string) => {
    const ok = await act.run(() =>
      post(`/checkout/${kind}/${id}/review`, {
        decision,
        ...(decision === 'reject' ? { reason } : {}),
      }),
    );
    if (ok) {
      setRejecting(null);
      setReason('');
      await state.reload();
      onChange();
    }
  };

  const decide = (kind: 'purchases' | 'coupon-orders', id: string) =>
    rejecting === id ? (
      <form
        className="row wrap"
        onSubmit={(e) => {
          e.preventDefault();
          void review(kind, id, 'reject');
        }}
      >
        <input
          autoFocus
          required
          placeholder={t('Why? e.g. No transfer arrived')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          style={{ flex: 1, minWidth: 160 }}
          data-testid="reject-reason"
        />
        <button className="danger" disabled={act.busy}>
          {t('Reject')}
        </button>
        <button type="button" className="ghost" onClick={() => setRejecting(null)}>
          {t('Back')}
        </button>
      </form>
    ) : (
      <div className="row">
        <button
          type="button"
          disabled={act.busy}
          onClick={() => void review(kind, id, 'approve')}
          data-testid="approve-transfer"
        >
          {t('Money arrived · Approve')}
        </button>
        <button type="button" className="ghost" onClick={() => setRejecting(id)}>
          {t('Reject')}
        </button>
      </div>
    );

  return (
    <Loaded
      state={state}
      isEmpty={(d) =>
        !d.purchases.length &&
        !d.couponOrders.length &&
        !d.notChecked.purchases.length &&
        !d.notChecked.couponOrders.length
      }
      empty={t('No transfers to check. When a client taps “I have sent it”, it shows here.')}
    >
      {(d) => (
        <div className="stack">
          <ErrorNote error={act.error} />
          {d.purchases.length || d.couponOrders.length ? (
            <p className="muted small">
              {t('Open your bank app. Approve only when the amount has arrived from this name.')}
            </p>
          ) : null}
          {d.purchases.map((p) => (
            <div key={p.id} className="card stack" data-testid="transfer-row">
              <div className="row between">
                <div>
                  <b>{p.client.name}</b>
                  <CallClient userId={p.client.userId} />
                  {p.client.staff ? (
                    <>
                      {' '}
                      <span className="pill warn">{t('Staff of this store')}</span>
                    </>
                  ) : null}
                  <div className="muted small">
                    {t('Purchase {no} · {n} items · sent {time}', {
                      no: p.receiptNo,
                      n: p.itemCount,
                      time: time(p.sentAt),
                    })}
                  </div>
                </div>
                <b style={{ fontSize: 20 }}>{won(p.transferAmount)}</b>
              </div>
              {p.couponAmount ? (
                <span className="muted small">
                  {t('Total {total}; {coupon} paid with coupon.', {
                    total: won(p.total),
                    coupon: won(p.couponAmount),
                  })}
                </span>
              ) : null}
              <SenderLine name={p.senderName} />
              {p.smsReceived ? <span className="pill warn">{t('SMS received')}</span> : null}
              {p.nameMismatch ? <span className="pill warn">{t('Name differs')}</span> : null}
              <AmountFlag
                differs={p.amountDiffers}
                paid={p.smsDepositAmount}
                total={p.transferAmount}
              />
              <ProofView proof={p.proof} />
              <LinesList lines={p.lines} />
              {decide('purchases', p.id)}
            </div>
          ))}
          {d.couponOrders.map((o) => (
            <div key={o.id} className="card stack" data-testid="coupon-transfer-row">
              <div className="row between">
                <div>
                  <b>{o.client?.name}</b>
                  <CallClient userId={o.client?.userId} />
                  <div className="muted small">
                    {t('Coupon {value} · sent {time}', {
                      value: won(o.value),
                      time: time(o.sentAt),
                    })}
                  </div>
                </div>
                <b style={{ fontSize: 20 }}>{won(o.price)}</b>
              </div>
              <SenderLine name={o.senderName} />
              {o.smsReceived ? <span className="pill warn">{t('SMS received')}</span> : null}
              {o.nameMismatch ? <span className="pill warn">{t('Name differs')}</span> : null}
              <AmountFlag differs={o.amountDiffers} paid={o.smsDepositAmount} total={o.price} />
              <ProofView proof={o.proof} />
              {decide('coupon-orders', o.id)}
            </div>
          ))}
          {d.notChecked.purchases.length || d.notChecked.couponOrders.length ? (
            <section className="stack">
              <h2>{t('Approved automatically · not checked yet')}</h2>
              <p className="muted small">
                {t('Look for each in your bank app, then tick it off.')}
              </p>
              {[
                ...d.notChecked.purchases.map((p) => ({
                  kind: 'purchases' as const,
                  id: p.id,
                  who: p.client.name,
                  amount: p.transferAmount,
                  at: p.paidAt,
                  nameMismatch: p.nameMismatch,
                  amountDiffers: p.amountDiffers,
                  smsDepositAmount: p.smsDepositAmount,
                })),
                ...d.notChecked.couponOrders.map((o) => ({
                  kind: 'coupon-orders' as const,
                  id: o.id,
                  who: o.client?.name ?? '',
                  amount: o.price,
                  at: o.sentAt,
                  nameMismatch: o.nameMismatch,
                  amountDiffers: o.amountDiffers,
                  smsDepositAmount: o.smsDepositAmount,
                })),
              ].map((x) => (
                <div key={x.id} className="card row between" data-testid="not-checked-row">
                  <span>
                    <b>{x.who}</b> <span className="muted small">{time(x.at)}</span>
                    {x.nameMismatch ? (
                      <>
                        {' '}
                        <span className="pill warn">{t('Name differs')}</span>
                      </>
                    ) : null}
                    {x.amountDiffers ? (
                      <>
                        {' '}
                        <AmountFlag differs paid={x.smsDepositAmount} total={x.amount} />
                      </>
                    ) : null}
                  </span>
                  <span className="row">
                    <b>{won(x.amount)}</b>
                    <button
                      type="button"
                      className="ghost"
                      disabled={act.busy}
                      onClick={() => void review(x.kind, x.id, 'checked')}
                    >
                      {t('Found it')}
                    </button>
                  </span>
                </div>
              ))}
            </section>
          ) : null}
        </div>
      )}
    </Loaded>
  );
}

function LinesList({ lines }: { lines: Line[] }) {
  return (
    <div className="list" style={{ padding: 0 }}>
      {lines.map((l) => (
        <div key={l.id} className="list-row small">
          <span className="grow">
            {l.quantity} × {l.name}
            {l.scaleLabel ? <span className="muted"> · {t('scale label')}</span> : null}
          </span>
          <span>{won(l.lineTotal)}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// HC-10, HC-12: purchases and refunds
// ---------------------------------------------------------------------------------------------

function Purchases({ admin }: { admin: boolean }) {
  const [day, setDay] = useState(seoulDate());
  const [status, setStatus] = useState('');
  const state = useLoad(
    () =>
      get<{ purchases: Purchase[] }>(
        `/checkout/purchases?day=${day}${status ? `&status=${status}` : ''}`,
      ),
    [day, status],
  );
  const [open, setOpen] = useState<string | null>(null);
  const act = useAction();
  const [reason, setReason] = useState('');

  const refund = async (id: string) => {
    if (
      !window.confirm(
        t('Refund this purchase? Stock and coupon money come back. Pay a transfer back yourself.'),
      )
    )
      return;
    const ok = await act.run(() => post(`/checkout/purchases/${id}/refund`, { reason }));
    if (ok) {
      setReason('');
      await state.reload();
    }
  };

  return (
    <div className="stack">
      <div className="row wrap">
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('Status')}>
          <option value="">{t('All')}</option>
          {['pending_payment', 'paid', 'checked', 'rejected', 'cancelled', 'refunded'].map((s) => (
            <option key={s} value={s}>
              {t(STATUS[s])}
            </option>
          ))}
        </select>
      </div>
      <Loaded
        state={state}
        isEmpty={(d) => !d.purchases.length}
        empty={t('No client purchases on this day.')}
      >
        {(d) => (
          <div className="stack">
            <div className="muted small">
              {t('{n} purchases · {total} paid', {
                n: d.purchases.length,
                total: won(
                  d.purchases
                    .filter((p) => p.status === 'paid' || p.status === 'checked')
                    .reduce((s, p) => s + p.total, 0),
                ),
              })}
            </div>
            {d.purchases.map((p) => (
              <div key={p.id} className="card stack" data-testid="purchase-row">
                <button
                  type="button"
                  className="plain row between"
                  onClick={() => setOpen(open === p.id ? null : p.id)}
                  style={{ textAlign: 'left', width: '100%' }}
                >
                  <span>
                    <b>{p.client.name}</b>{' '}
                    {p.client.staff ? (
                      <>
                        {' '}
                        <span className="pill warn">{t('Staff of this store')}</span>
                      </>
                    ) : null}
                    <span className="muted small">
                      #{p.receiptNo} · {time(p.orderedAt)}
                    </span>
                    <br />
                    <span className={`pill ${STATUS_PILL[p.status] ?? ''}`}>
                      {t(STATUS[p.status] ?? p.status)}
                    </span>
                  </span>
                  <b>{won(p.total)}</b>
                </button>
                {open === p.id ? (
                  <div className="stack">
                    <CallClient userId={p.client.userId} />
                    {p.transferAmount ? <SenderLine name={p.senderName} /> : null}
                    {p.transferAmount ? <ProofView proof={p.proof} /> : null}
                    <LinesList lines={p.lines} />
                    <div className="muted small stack" style={{ gap: 2 }}>
                      {p.couponAmount ? (
                        <span>{t('Coupon {n}', { n: won(p.couponAmount) })}</span>
                      ) : null}
                      {p.transferAmount ? (
                        <span>
                          {t('Transfer {n}', { n: won(p.transferAmount) })}
                          {p.autoApproved
                            ? ` · ${p.transferCheckedAt ? t('approved automatically, checked') : t('approved automatically, not checked')}`
                            : p.reviewedBy
                              ? ` · ${t('approved by {name}', { name: p.reviewedBy })}`
                              : ''}
                        </span>
                      ) : null}
                      {p.pass?.usedAt ? (
                        <span>
                          {t('Pass checked {time} by {name}', {
                            time: time(p.pass.usedAt),
                            name: p.pass.usedBy ?? '',
                          })}
                        </span>
                      ) : null}
                      {p.rejectReason ? (
                        <span>{t('Rejected: {r}', { r: p.rejectReason })}</span>
                      ) : null}
                      {p.refundReason ? (
                        <span>
                          {t('Refunded {time} by {name}: {r}', {
                            time: time(p.refundedAt),
                            name: p.refundedBy ?? '',
                            r: p.refundReason,
                          })}
                        </span>
                      ) : null}
                    </div>
                    {admin && (p.status === 'paid' || p.status === 'checked') ? (
                      <form
                        className="row wrap"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void refund(p.id);
                        }}
                      >
                        <input
                          required
                          placeholder={t('Reason for the refund')}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          style={{ flex: 1, minWidth: 160 }}
                        />
                        <button className="danger ghost" disabled={act.busy}>
                          {t('Refund')}
                        </button>
                      </form>
                    ) : null}
                    <ErrorNote error={act.error} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// HC-5, HC-9: clients and manual coupon changes
// ---------------------------------------------------------------------------------------------

interface ClientRow {
  userId: string;
  name: string;
  phone: string | null;
  joinedAt: string;
  left: boolean;
  lastPurchaseAt: string | null;
  purchases: number;
  totalSpent: number;
  couponBalance: number;
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?';

/** +821058119669 → 010-5811-9669 (Korean mobile); anything else as stored. */

function Clients({ admin }: { admin: boolean }) {
  const state = useLoad(() => get<{ clients: ClientRow[] }>('/checkout/clients'));
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="stack">
      <input
        type="search"
        placeholder={t('Search by name or phone')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <Loaded
        state={state}
        isEmpty={(d) => !d.clients.length}
        empty={t('No clients yet. Share your join link or print its QR poster (Setup).')}
      >
        {(d) => {
          const term = q.trim().toLowerCase().replace(/-/g, '');
          const rows = d.clients.filter(
            (c) =>
              !term ||
              c.name.toLowerCase().includes(term) ||
              (c.phone ?? '').replace('+82', '0').includes(term),
          );
          return (
            <div className="stack">
              <span className="muted small">
                {d.clients.length === 1 ? t('1 client') : t('{n} clients', { n: d.clients.length })}
              </span>
              {rows.length ? null : <div className="empty">{t('No client matches.')}</div>}
              {rows.map((c) => (
                <div key={c.userId} className="card co-client" data-testid="client-row">
                  <button
                    type="button"
                    className="plain co-client-head"
                    aria-expanded={open === c.userId}
                    onClick={() => setOpen(open === c.userId ? null : c.userId)}
                  >
                    <span className="avatar co-avatar" aria-hidden>
                      {initials(c.name)}
                    </span>
                    <span className="grow">
                      <span className="co-client-name">
                        <b>{c.name}</b>
                        {c.left ? <span className="pill grey">{t('Left')}</span> : null}
                      </span>
                      <span className="muted small">
                        {t('joined {date}', { date: shortDate(c.joinedAt) })}
                      </span>
                    </span>
                    <span className="co-chevron" aria-hidden>
                      ›
                    </span>
                  </button>
                  {/* Issue 147: the number calls, beside the head because a link cannot sit in a button. */}
                  {open !== c.userId && c.phone ? (
                    <span className="co-client-call">
                      <CallClient phone={c.phone} />
                    </span>
                  ) : null}
                  <div className="co-client-stats">
                    <span>
                      <span className="muted small">{t('Spent')}</span>
                      <b>{won(c.totalSpent)}</b>
                    </span>
                    <span>
                      <span className="muted small">{t('Coupon')}</span>
                      <b className={c.couponBalance > 0 ? 'co-coupon' : ''}>
                        {won(c.couponBalance)}
                      </b>
                    </span>
                    <span>
                      <span className="muted small">{t('Last bought')}</span>
                      <b>{c.lastPurchaseAt ? shortDate(c.lastPurchaseAt) : '—'}</b>
                    </span>
                  </div>
                  {open === c.userId ? (
                    <ClientDetail
                      admin={admin}
                      userId={c.userId}
                      name={c.name}
                      phone={c.phone}
                      onChanged={() => void state.reload()}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}

const POINT_KIND: Record<string, string> = {
  earn: mark('Purchase'),
  reverse: mark('Refund'),
  adjust: mark('By hand'),
};

/**
 * Decided 2026-12-10 (owner): a client's points at this store. Admins add or take them with a
 * reason; taking them is how points are used (a gift or discount at the counter).
 */
function ClientPoints({
  admin,
  userId,
  points,
  history,
  onChanged,
}: {
  /** Changes points; without it they are only shown. */
  admin: boolean;
  userId: string;
  points: number;
  history: { id: string; amount: number; kind: string; reason: string | null; createdAt: string }[];
  onChanged: () => void;
}) {
  const act = useAction();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const save = async (sign: 1 | -1) => {
    const n = Math.abs(Math.trunc(Number(amount)));
    if (!n || !reason.trim()) return;
    const ok = await act.run(() =>
      post(`/checkout/clients/${userId}/points-adjust`, {
        amount: sign * n,
        reason: reason.trim(),
      }),
    );
    if (ok) {
      setAmount('');
      setReason('');
      onChanged();
    }
  };
  return (
    <div className="card stack" data-testid="client-points">
      <div className="row between">
        <b>{t('Points')}</b>
        <b style={{ fontSize: 18 }} data-testid="client-points-balance">
          {points.toLocaleString(intl())}
        </b>
      </div>
      {admin ? (
        <div className="co-adjust">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]+"
            placeholder={t('Points')}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))}
            data-testid="points-amount"
          />
          <input
            placeholder={t('Reason, e.g. free coffee')}
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
            data-testid="points-reason"
          />
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              disabled={act.busy || !amount || !reason.trim()}
              onClick={() => void save(-1)}
              data-testid="points-use"
            >
              {t('Use points')}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={act.busy || !amount || !reason.trim()}
              onClick={() => void save(1)}
            >
              {t('Add points')}
            </button>
          </div>
        </div>
      ) : null}
      <ErrorNote error={act.error} />
      {history.length ? (
        <div className="stack" style={{ gap: 4 }}>
          {history.slice(0, 10).map((h) => (
            <div key={h.id} className="row between small">
              <span className="muted">
                {shortDate(h.createdAt)} · {t(POINT_KIND[h.kind] ?? h.kind)}
                {h.reason ? ` · ${h.reason}` : ''}
              </span>
              <b>{h.amount > 0 ? `+${h.amount}` : h.amount}</b>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Decided 2026-12-24 (owner, decision 2): bank deposit names the store remembers for a client,
 * saved when someone approved a transfer whose deposit name did not match. A deposit from one of
 * them is matched on its own. Forget stops that; the history stays.
 */
function ClientBankNames({
  admin,
  userId,
  names,
  onChanged,
}: {
  admin: boolean;
  userId: string;
  names: { id: string; name: string; createdAt: string; createdBy: string | null }[];
  onChanged: () => void;
}) {
  const act = useAction();
  const forget = async (id: string) => {
    const ok = await act.run(() => post(`/checkout/clients/${userId}/bank-names/${id}/forget`));
    if (ok) onChanged();
  };
  return (
    <section className="card stack" data-testid="client-bank-names">
      <b className="small">{t('Bank names we know')}</b>
      {names.length ? (
        names.map((n) => (
          <div key={n.id} className="row between" data-testid="client-bank-name">
            <span style={{ minWidth: 0 }}>
              <b>{n.name}</b>
              <span className="muted small">
                {' '}
                ·{' '}
                {n.createdBy
                  ? t('saved by {name}, {time}', { name: n.createdBy, time: time(n.createdAt) })
                  : time(n.createdAt)}
              </span>
            </span>
            {admin ? (
              <button
                type="button"
                className="ghost"
                disabled={act.busy}
                onClick={() => void forget(n.id)}
                data-testid="forget-bank-name"
              >
                {t('Forget')}
              </button>
            ) : null}
          </div>
        ))
      ) : (
        <span className="muted small">
          {t(
            'None yet. When you approve a transfer whose bank name differs, that name is kept here and matched next time.',
          )}
        </span>
      )}
      <ErrorNote error={act.error} />
    </section>
  );
}

function ClientDetail({
  admin,
  userId,
  name,
  phone,
  onChanged,
}: {
  /** Changes coupon balance and points; a Manager only sees them (decided 2026-12-26, owner). */
  admin: boolean;
  userId: string;
  name: string;
  phone: string | null;
  onChanged: () => void;
}) {
  const router = useRouter();
  const state = useLoad(
    () =>
      get<{
        client: { couponBalance: number; points?: number };
        bankNames?: { id: string; name: string; createdAt: string; createdBy: string | null }[];
        pointHistory?: {
          id: string;
          amount: number;
          kind: string;
          reason: string | null;
          createdAt: string;
        }[];
        purchases: Purchase[];
        couponHistory: {
          id: string;
          amount: number;
          kind: string;
          reason: string | null;
          at: string;
        }[];
      }>(`/checkout/clients/${userId}`),
    [userId],
  );
  const act = useAction();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act.run(() =>
      post(`/checkout/clients/${userId}/coupon-adjust`, { amount: Number(amount), reason }),
    );
    if (ok) {
      setAmount('');
      setReason('');
      await state.reload();
      onChanged();
    }
  };
  return (
    <Loaded state={state}>
      {(d) => (
        <div className="stack">
          <CallClient phone={phone} button />
          <button
            type="button"
            className="ghost"
            onClick={() =>
              router.push(
                `/app/checkout?tab=clients&sub=messages&client=${userId}&name=${encodeURIComponent(name)}`,
              )
            }
            data-testid="message-client"
          >
            {t('Message {name}', { name })}
          </button>
          <ClientPoints
            admin={admin}
            userId={userId}
            points={d.client.points ?? 0}
            history={d.pointHistory ?? []}
            onChanged={() => void state.reload()}
          />
          <ClientBankNames
            admin={admin}
            userId={userId}
            names={d.bankNames ?? []}
            onChanged={() => void state.reload()}
          />
          {admin ? (
            <form className="co-adjust" onSubmit={save}>
              <b className="small">{t('Change coupon balance')}</b>
              <input
                type="text"
                inputMode="numeric"
                pattern="-?[0-9]+"
                required
                placeholder={t('+5000 or -5000')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <input
                required
                placeholder={t('Reason')}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <button className="ghost" disabled={act.busy}>
                {t('Save')}
              </button>
            </form>
          ) : null}
          <ErrorNote error={act.error} />
          {d.couponHistory.length ? (
            <div className="list" style={{ padding: 0 }}>
              {d.couponHistory.map((h) => (
                <div key={h.id} className="list-row small">
                  <span className="grow">
                    {t(KINDS[h.kind] ?? h.kind)} {h.reason ? `· ${h.reason}` : ''}
                    <span className="muted"> {shortDate(h.at)}</span>
                  </span>
                  <b>{h.amount > 0 ? `+${won(h.amount)}` : won(h.amount)}</b>
                </div>
              ))}
            </div>
          ) : null}
          <span className="muted small">{t('{n} purchases', { n: d.purchases.length })}</span>
          {d.purchases.slice(0, 20).map((p) => (
            <div key={p.id} className="list-row small">
              <span className="grow">
                #{p.receiptNo} · {time(p.orderedAt)} · {t(STATUS[p.status] ?? p.status)}
              </span>
              <b>{won(p.total)}</b>
            </div>
          ))}
        </div>
      )}
    </Loaded>
  );
}

const KINDS: Record<string, string> = {
  top_up: mark('Coupon bought'),
  spend: mark('Spent'),
  refund: mark('Refunded'),
  adjust: mark('Changed by the store'),
};

// ---------------------------------------------------------------------------------------------
// HC-2, HC-3: setup and join link
// ---------------------------------------------------------------------------------------------

interface Settings {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  autoApproveTransfers: boolean;
  autoApproveCoupons: boolean;
  passMinutes: number;
  pointsEnabled: boolean;
  pointsRate: number;
  /** Decided 2026-12-12: reports of unknown barcodes (set in the Unknown barcodes tab). */
  unregisteredReports: boolean;
  /** Decided 2026-12-16 (owner): clients may scan outside the store (off: only once found inside). */
  scanAnywhere: boolean;
  /** Decided 2026-12-21 (owner): clients this close to the store's pin are connected by themselves. */
  joinRadiusM: number;
  /** Decided 2026-12-18 (owner): percent off the part clients pay by transfer (0 = off). */
  transferDiscount: number;
  /** Decided 2026-12-30: known clients may take the items now and pay by a date. */
  payLater: boolean;
  payLaterMax: number;
  payLaterDays: number;
  ready: boolean;
  /** Issue 146: the store has a saved place, so HayPay can find clients inside. */
  located?: boolean;
}

function Setup({ onSaved }: { onSaved: () => void }) {
  const state = useLoad(() => get<{ settings: Settings }>('/checkout/settings'));
  const [f, setF] = useState<Settings | null>(null);
  const act = useAction();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (state.data && !f) setF(state.data.settings);
  }, [state.data, f]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!f) return;
    const ok = await act.run(() =>
      put('/checkout/settings', {
        bankName: f.bankName,
        accountNumber: f.accountNumber,
        accountHolder: f.accountHolder,
        autoApproveTransfers: f.autoApproveTransfers,
        autoApproveCoupons: f.autoApproveCoupons,
        passMinutes: f.passMinutes,
        pointsEnabled: f.pointsEnabled,
        pointsRate: f.pointsRate,
        scanAnywhere: f.scanAnywhere,
        joinRadiusM: f.joinRadiusM,
        transferDiscount: f.transferDiscount,
        payLater: f.payLater,
        ...(f.payLater ? { payLaterMax: f.payLaterMax, payLaterDays: f.payLaterDays } : {}),
      }),
    );
    if (ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
      onSaved();
    }
  };

  return (
    <div className="stack">
      <Loaded state={state}>
        {() =>
          f ? (
            <>
              {state.data?.settings.located === false ? (
                <div className="notice co-no-place" role="status" data-testid="no-place">
                  <span>
                    {f.scanAnywhere
                      ? t(
                          'Your store’s location is not set. HayPay cannot connect clients when they walk in.',
                        )
                      : t(
                          'Your store’s location is not set, so clients cannot scan here. HayPay must find them inside your store first.',
                        )}
                  </span>
                  <Link className="btn ghost" href="/app/organization#location">
                    {t('Set the location')}
                  </Link>
                </div>
              ) : null}
              <form className="card form" onSubmit={save} data-testid="checkout-setup">
                <h2 style={{ margin: 0 }}>{t('Bank account for transfers')}</h2>
                <span className="muted small">
                  {t('Clients copy it in one tap: bank name, a space, then the number.')}{' '}
                  <Link href="/app/settings">
                    {t('To confirm transfers from a bank SMS, set it up in Settings.')}
                  </Link>
                </span>
                <label>
                  {t('Bank name')}
                  <input
                    required
                    placeholder="KB국민은행"
                    value={f.bankName}
                    onChange={(e) => setF({ ...f, bankName: e.target.value })}
                  />
                  <FieldError fields={act.fields} name="bankName" />
                </label>
                <label>
                  {t('Account number')}
                  <input
                    required
                    inputMode="numeric"
                    placeholder="123456-01-234567"
                    value={f.accountNumber}
                    onChange={(e) => setF({ ...f, accountNumber: e.target.value })}
                  />
                  <FieldError fields={act.fields} name="accountNumber" />
                </label>
                <label>
                  {t('Account holder')}
                  <input
                    required
                    value={f.accountHolder}
                    onChange={(e) => setF({ ...f, accountHolder: e.target.value })}
                  />
                </label>
                <div className="co-switches">
                  <label className="switch-row">
                    <span>
                      {t('Approve transfers automatically')}
                      <span className="muted small co-switch-sub">
                        {t(
                          'Off: staff approve each transfer after seeing it in the bank. On: the client gets the QR code at once, and each transfer waits to be ticked off as checked.',
                        )}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={f.autoApproveTransfers}
                      onChange={(e) => setF({ ...f, autoApproveTransfers: e.target.checked })}
                    />
                  </label>
                  {/* Decided 2026-12-10 (owner): coupons have their own switch, off by default. */}
                  <label className="switch-row">
                    <span>
                      {t('Approve coupon purchases automatically')}
                      <span className="muted small co-switch-sub">
                        {t(
                          'Separate from transfers: a coupon is money you hold for the client. Off: staff approve each coupon after seeing the transfer in the bank. On: the coupon is added as soon as the client says it is sent.',
                        )}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={f.autoApproveCoupons}
                      onChange={(e) => setF({ ...f, autoApproveCoupons: e.target.checked })}
                      data-testid="auto-approve-coupons"
                    />
                  </label>
                  {/* Decided 2026-12-10 (owner): points on purchases, off until the store turns them on. */}
                  <label className="switch-row">
                    <span>
                      {t('Give points on purchases')}
                      <span className="muted small co-switch-sub">
                        {t(
                          'Clients collect points on what they pay by transfer here (coupon money earns none). You use them up for a gift or discount in Clients.',
                        )}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={f.pointsEnabled}
                      onChange={(e) => setF({ ...f, pointsEnabled: e.target.checked })}
                      data-testid="points-enabled"
                    />
                  </label>
                  {f.pointsEnabled ? (
                    <label>
                      {t('Points rate (% of the amount paid)')}
                      <input
                        type="number"
                        min={0.01}
                        max={20}
                        step={0.01}
                        value={f.pointsRate}
                        onChange={(e) => setF({ ...f, pointsRate: Number(e.target.value) })}
                        style={{ width: 100 }}
                        data-testid="points-rate"
                      />
                      <span className="muted small">
                        {t('A ₩10,000 purchase gives {n} points.', {
                          n: Math.floor((10_000 * Math.round(f.pointsRate * 100)) / 10_000),
                        })}
                      </span>
                    </label>
                  ) : null}
                  {/* Decided 2026-12-18 (owner): the store's own percent off transfer payments. */}
                  <label>
                    {t('Transfer discount (%)')}
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={30}
                      step={0.01}
                      value={f.transferDiscount}
                      onChange={(e) => setF({ ...f, transferDiscount: Number(e.target.value) })}
                      style={{ width: 100 }}
                      data-testid="transfer-discount"
                    />
                    <span className="muted small">
                      {f.transferDiscount > 0
                        ? t(
                            'Clients pay ₩{n} by transfer for a ₩10,000 purchase. Only the transfer part is discounted, never coupons.',
                            {
                              n: (
                                10_000 -
                                Math.floor((10_000 * Math.round(f.transferDiscount * 100)) / 10_000)
                              ).toLocaleString(),
                            },
                          )
                        : t('0 = off. Clients pay the full price by transfer.')}
                    </span>
                    <FieldError fields={act.fields} name="transferDiscount" />
                  </label>
                  {/* Decided 2026-12-30: off until an admin turns it on. */}
                  <label className="switch-row">
                    <span>
                      {t('Let clients pay later')}
                      <span className="muted small co-switch-sub">
                        {t(
                          'A client who already paid for a purchase here can take items now and send the transfer by a date. One at a time. You see who owes in Payments → Pay later.',
                        )}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={f.payLater}
                      onChange={(e) => setF({ ...f, payLater: e.target.checked })}
                      data-testid="pay-later-on"
                    />
                  </label>
                  {f.payLater ? (
                    <div className="row wrap">
                      <label>
                        {t('Up to (won)')}
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1000}
                          max={1000000}
                          step={1}
                          value={f.payLaterMax}
                          onChange={(e) => setF({ ...f, payLaterMax: Number(e.target.value) })}
                          style={{ width: 130 }}
                          data-testid="pay-later-max"
                        />
                        <FieldError fields={act.fields} name="payLaterMax" />
                      </label>
                      <label>
                        {t('Days to pay')}
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={14}
                          step={1}
                          value={f.payLaterDays}
                          onChange={(e) => setF({ ...f, payLaterDays: Number(e.target.value) })}
                          style={{ width: 100 }}
                          data-testid="pay-later-days"
                        />
                        <FieldError fields={act.fields} name="payLaterDays" />
                      </label>
                    </div>
                  ) : null}
                  {/* Decided 2026-12-16 (owner): off by default, clients scan only in the store. */}
                  <label className="switch-row">
                    <span>
                      {t('Let clients scan outside the store')}
                      <span className="muted small co-switch-sub">
                        {f.scanAnywhere
                          ? t(
                              'On: clients can scan your products and pay from anywhere, for example at home.',
                            )
                          : t(
                              'Off: clients scan only inside your store. HayPay checks their location (within {n} m of your store’s pin) when they open Scan.',
                              { n: f.joinRadiusM },
                            )}
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={f.scanAnywhere}
                      onChange={(e) => setF({ ...f, scanAnywhere: e.target.checked })}
                      data-testid="scan-anywhere"
                    />
                  </label>
                  {/* Decided 2026-12-21 (owner): clients inside the store are connected by
                    themselves; inside is within this many metres of the pin (40 m by default). */}
                  <label>
                    {t('Connect clients within (metres)')}
                    <input
                      type="number"
                      inputMode="numeric"
                      min={20}
                      max={500}
                      step={1}
                      value={f.joinRadiusM}
                      onChange={(e) => setF({ ...f, joinRadiusM: Number(e.target.value) })}
                      style={{ width: 100 }}
                      data-testid="join-radius"
                    />
                    <span className="muted small">
                      {t(
                        'A HayPay client this close to your store’s pin is inside your store: HayPay connects them to your store by itself when they open the app. 40 m suits most stores; make it larger for a big store or a weak signal indoors (20 to 500 m).',
                      )}
                    </span>
                    <FieldError fields={act.fields} name="joinRadiusM" />
                  </label>
                </div>
                <label>
                  {t('QR code works for (minutes)')}
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={f.passMinutes}
                    onChange={(e) => setF({ ...f, passMinutes: Number(e.target.value) })}
                    style={{ width: 100 }}
                  />
                </label>
                <button disabled={act.busy}>{saved ? t('Saved') : t('Save')}</button>
                <ErrorNote error={act.error} />
              </form>
            </>
          ) : null
        }
      </Loaded>
      <SpeakerSetup />
      <ClientJoinLink />
    </div>
  );
}

interface Link {
  id: string;
  path: string;
  createdAt: string;
  lastUsedAt: string | null;
}

function ClientJoinLink() {
  const { org } = useSession();
  const state = useLoad(() => get<{ link: Link | null }>('/checkout/link'));
  const act = useAction();
  const [copied, setCopied] = useState(false);
  const [poster, setPoster] = useState(false);
  const link = state.data?.link ?? null;
  const url = link ? `${CLIENT_APP_URL}${link.path}` : '';

  const make = async (replace: boolean) => {
    if (
      replace &&
      !window.confirm(t('Make a new link? The current link and printed posters stop working.'))
    )
      return;
    const ok = await act.run(() => post('/checkout/link'));
    if (ok) await state.reload();
  };
  const turnOff = async () => {
    if (!window.confirm(t('Turn the link off? Clients already connected stay connected.'))) return;
    const ok = await act.run(() => post('/checkout/link/revoke'));
    if (ok) await state.reload();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      act.setError(t('Copy did not work here. Select the link and copy it.'));
    }
  };

  if (state.loading && !state.data) return null;
  return (
    <section className="card stack" data-testid="client-join-link">
      <div>
        <h2 style={{ margin: 0 }}>{t('Join link for clients')}</h2>
        <span className="muted small">
          {t(
            'A client who opens it, or scans the poster at your door, adds your store to their app.',
          )}
        </span>
      </div>
      {link ? (
        <>
          <div className="row">
            <input
              readOnly
              value={url}
              aria-label={t('Join link')}
              onFocus={(e) => e.currentTarget.select()}
              style={{ flex: 1, minWidth: 0 }}
              data-testid="client-join-url"
            />
            <button type="button" onClick={() => void copy()}>
              {copied ? t('Copied') : t('Copy')}
            </button>
          </div>
          <div className="row wrap">
            <button type="button" onClick={() => setPoster(!poster)}>
              {poster ? t('Hide poster') : t('QR poster')}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() => void make(true)}
            >
              {t('New link')}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() => void turnOff()}
            >
              {t('Turn off')}
            </button>
          </div>
          {poster ? <JoinPoster joinUrl={url} storeName={org?.organization.name ?? ''} /> : null}
        </>
      ) : (
        <button type="button" disabled={act.busy} onClick={() => void make(false)}>
          {t('Create join link')}
        </button>
      )}
      <ErrorNote error={act.error ?? state.error} />
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// HC-4: menu
// ---------------------------------------------------------------------------------------------

interface Card {
  productId: string;
  name: string;
  imageUrl: string | null;
  price: number | null;
}
interface ProductHit {
  id: string;
  name: string;
  imageUrl: string | null;
  anchorPrice: number | null;
}

function ProductSearch({ onPick, hint }: { onPick: (p: ProductHit) => void; hint?: string }) {
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const state = useLoad(
    () =>
      term
        ? get<{ items: ProductHit[] }>(`/market/products?limit=20&q=${encodeURIComponent(term)}`)
        : Promise.resolve({ items: [] as ProductHit[] }),
    [term],
  );
  return (
    <div className="stack" style={{ gap: 6 }}>
      <input
        type="search"
        placeholder={hint ?? t('Search your items')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        data-testid="co-product-search"
      />
      {term && state.data?.items.length ? (
        <div className="list" style={{ padding: 0 }}>
          {state.data.items.map((p) => (
            <button
              key={p.id}
              type="button"
              className="plain list-row"
              style={{ width: '100%', textAlign: 'left' }}
              onClick={() => {
                onPick(p);
                setQ('');
              }}
            >
              <span className="grow">{p.name}</span>
              <span className="muted small">
                {p.anchorPrice ? won(p.anchorPrice) : t('No price')}
              </span>
            </button>
          ))}
        </div>
      ) : term && !state.loading ? (
        <span className="muted small">{t('No item matches.')}</span>
      ) : null}
    </div>
  );
}

/**
 * Decided 2026-12-10 (owner): add or change an item's picture right in Menu setup. The picture is
 * saved on the product at once (same upload as Products); the menu itself still needs Save.
 */
function MenuPicture({ item, onChange }: { item: Card; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const pic = await shrinkPicture({ name: file.name || 'picture.jpg', blob: file });
      const form = new FormData();
      form.set('file', pic.blob, pic.name);
      const img = await post<{ imageKey: string }>('/market/product-images', form);
      const send = async () => {
        const now = await get<{ version: number }>(`/market/products/${item.productId}`);
        return patch<{ imageUrl: string | null }>(
          `/market/products/${item.productId}`,
          { imageKey: img.imageKey },
          { ifMatch: now.version },
        );
      };
      let saved;
      try {
        saved = await send();
      } catch (e) {
        // Someone changed the product meanwhile: read it again; the picture is the only change.
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
        saved = await send();
      }
      if (saved.imageUrl) onChange(saved.imageUrl);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Could not save the picture. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <label
      className="menu-pic"
      title={item.imageUrl ? t('Change picture') : t('Add picture')}
      data-testid="menu-picture"
    >
      {item.imageUrl ? (
        <img src={item.imageUrl} alt="" width={40} height={40} />
      ) : (
        <span className="menu-pic-add">{busy ? '…' : '+'}</span>
      )}
      <span className="small">
        {busy ? t('Saving…') : item.imageUrl ? t('Change') : t('Add picture')}
      </span>
      <input
        type="file"
        accept="image/*"
        hidden
        disabled={busy}
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {error ? <span className="field-error">{error}</span> : null}
    </label>
  );
}

function Menu() {
  const state = useLoad(() => get<{ items: Card[] }>('/checkout/menu'));
  const [items, setItems] = useState<Card[] | null>(null);
  const act = useAction();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (state.data && !items) setItems(state.data.items);
  }, [state.data, items]);
  const list = items ?? [];
  const move = (i: number, d: number) => {
    const next = [...list];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x!);
    setItems(next);
  };
  const save = async () => {
    const res = await act.run(() =>
      put<{ items: Card[] }>('/checkout/menu', { productIds: list.map((x) => x.productId) }),
    );
    if (res) {
      setItems(res.items);
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    }
  };
  const problem = (i: number) => act.fields[`productIds.${i}`]?.[0];
  return (
    <div className="stack">
      <p className="muted small">
        {t(
          'Items without a barcode (samsa, pastries…) that clients tap to add. Each needs a price. An item without a picture is saved but hidden from clients until it has one.',
        )}
      </p>
      <ProductSearch
        hint={t('Add an item to the menu')}
        onPick={(p) => {
          if (list.some((x) => x.productId === p.id)) return;
          setItems([
            ...list,
            { productId: p.id, name: p.name, imageUrl: p.imageUrl, price: p.anchorPrice },
          ]);
        }}
      />
      <Loaded state={state}>
        {() =>
          list.length ? (
            <div className="list" style={{ padding: 0 }} data-testid="menu-list">
              {list.map((x, i) => (
                <div key={x.productId} className="list-row">
                  <MenuPicture
                    item={x}
                    onChange={(imageUrl) =>
                      setItems((cur) =>
                        (cur ?? []).map((y) =>
                          y.productId === x.productId ? { ...y, imageUrl } : y,
                        ),
                      )
                    }
                  />
                  <span className="grow">
                    {x.name}
                    <br />
                    <span className="muted small">{x.price ? won(x.price) : t('No price')}</span>
                    {x.imageUrl ? null : (
                      <span className="muted small" style={{ display: 'block' }}>
                        {t('Hidden from clients until it has a picture.')}
                      </span>
                    )}
                    {problem(i) ? <span className="field-error">{problem(i)}</span> : null}
                  </span>
                  <button
                    type="button"
                    className="ghost small"
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                    aria-label={t('Up')}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="ghost small"
                    disabled={i === list.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={t('Down')}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => setItems(list.filter((y) => y.productId !== x.productId))}
                    aria-label={t('Remove')}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">{t('The menu is empty. Search above to add items.')}</div>
          )
        }
      </Loaded>
      <button type="button" disabled={act.busy} onClick={() => void save()} data-testid="save-menu">
        {saved ? t('Saved') : t('Save menu')}
      </button>
      <ErrorNote error={act.error} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// HC-7, HC-8: app-only prices and new products
// ---------------------------------------------------------------------------------------------

function Prices() {
  const prices = useLoad(() =>
    get<{
      appPrices: {
        id: string;
        name: string;
        price: number;
        from: string;
        until: string | null;
        running: boolean;
        nowPrice: number | null;
      }[];
    }>('/checkout/app-prices'),
  );
  const fresh = useLoad(() =>
    get<{ newProducts: { id: string; name: string; until: string | null }[] }>(
      '/checkout/new-products',
    ),
  );
  const act = useAction();
  const [pick, setPick] = useState<ProductHit | null>(null);
  const [price, setPrice] = useState('');
  const [until, setUntil] = useState('');
  const [newPick, setNewPick] = useState<ProductHit | null>(null);
  const [newUntil, setNewUntil] = useState('');

  const addPrice = async (e: FormEvent) => {
    e.preventDefault();
    if (!pick) return;
    const ok = await act.run(() =>
      post('/checkout/app-prices', {
        productId: pick.id,
        price: Number(price),
        ...(until ? { until } : {}),
      }),
    );
    if (ok) {
      setPick(null);
      setPrice('');
      setUntil('');
      await prices.reload();
    }
  };
  const addNew = async (e: FormEvent) => {
    e.preventDefault();
    if (!newPick) return;
    const ok = await act.run(() =>
      post('/checkout/new-products', {
        productId: newPick.id,
        ...(newUntil ? { until: newUntil } : {}),
      }),
    );
    if (ok) {
      setNewPick(null);
      setNewUntil('');
      await fresh.reload();
    }
  };
  const end = async (url: string, reload: () => Promise<void>) => {
    const ok = await act.run(() => post(url));
    if (ok) await reload();
  };

  return (
    <div className="stack">
      <section className="card stack">
        <h2 style={{ margin: 0 }}>{t('App-only prices')}</h2>
        <span className="muted small">
          {t('A lower price only clients paying in the app see and pay, like a sale.')}
        </span>
        {pick ? (
          <form className="form" onSubmit={addPrice}>
            <b>{pick.name}</b>
            <span className="muted small">
              {t('Shelf price {p}', { p: pick.anchorPrice ? won(pick.anchorPrice) : t('none') })}
            </span>
            <div className="row wrap">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                required
                placeholder={t('App price')}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                style={{ width: 140 }}
              />
              <label className="row small">
                {t('Last day')}
                <input
                  type="date"
                  value={until}
                  min={seoulDate()}
                  onChange={(e) => setUntil(e.target.value)}
                />
              </label>
            </div>
            <div className="row">
              <button disabled={act.busy}>{t('Start')}</button>
              <button type="button" className="ghost" onClick={() => setPick(null)}>
                {t('Back')}
              </button>
            </div>
          </form>
        ) : (
          <ProductSearch hint={t('Choose an item for an app price')} onPick={setPick} />
        )}
        <Loaded
          state={prices}
          isEmpty={(d) => !d.appPrices.length}
          empty={t('No app-only prices.')}
        >
          {(d) => (
            <div className="list" style={{ padding: 0 }}>
              {d.appPrices.map((p) => (
                <div key={p.id} className="list-row">
                  <span className="grow">
                    {p.name}
                    <br />
                    <span className="muted small">
                      {p.running ? t('Running') : t('From {d}', { d: shortDate(p.from) })}
                      {p.until ? ` · ${t('until {d}', { d: shortDate(p.until) })}` : ''}
                    </span>
                  </span>
                  <b>{won(p.price)}</b>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => void end(`/checkout/app-prices/${p.id}/end`, prices.reload)}
                  >
                    {t('End')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </Loaded>
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>{t('New products')}</h2>
        <span className="muted small">
          {t('Shown in a New products row on your store page in the app.')}
        </span>
        {newPick ? (
          <form className="row wrap" onSubmit={addNew}>
            <b>{newPick.name}</b>
            <label className="row small">
              {t('Until')}
              <input
                type="date"
                value={newUntil}
                min={seoulDate()}
                onChange={(e) => setNewUntil(e.target.value)}
              />
            </label>
            <button disabled={act.busy}>{t('Add')}</button>
            <button type="button" className="ghost" onClick={() => setNewPick(null)}>
              {t('Back')}
            </button>
          </form>
        ) : (
          <ProductSearch hint={t('Choose a new item')} onPick={setNewPick} />
        )}
        <Loaded
          state={fresh}
          isEmpty={(d) => !d.newProducts.length}
          empty={t('No new products marked.')}
        >
          {(d) => (
            <div className="list" style={{ padding: 0 }}>
              {d.newProducts.map((p) => (
                <div key={p.id} className="list-row">
                  <span className="grow">
                    {p.name}
                    {p.until ? (
                      <span className="muted small">
                        {' '}
                        · {t('until {d}', { d: shortDate(p.until) })}
                      </span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => void end(`/checkout/new-products/${p.id}/end`, fresh.reload)}
                  >
                    {t('Remove')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </Loaded>
      </section>
      <ErrorNote error={act.error} />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// HC-9, HC-13: coupon offers and groups
// ---------------------------------------------------------------------------------------------

function Coupons() {
  const { org } = useSession();
  const offers = useLoad(() =>
    get<{ offers: { id: string; price: number; value: number; active: boolean }[] }>(
      '/checkout/coupon-offers',
    ),
  );
  const group = useLoad(() =>
    get<{
      group: {
        id: string;
        name: string;
        stores: { id: string; name: string }[];
        canManage: boolean;
      } | null;
    }>('/checkout/coupon-groups'),
  );
  const owned = useLoad(() =>
    get<{ stores: { id: string; name: string }[] }>('/checkout/owned-stores'),
  );
  const act = useAction();
  const [price, setPrice] = useState('10000');
  const [value, setValue] = useState('12000');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);

  const addOffer = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act.run(() =>
      post('/checkout/coupon-offers', { price: Number(price), value: Number(value) }),
    );
    if (ok) await offers.reload();
  };
  const toggle = async (id: string, active: boolean) => {
    const ok = await act.run(() => patch(`/checkout/coupon-offers/${id}`, { active }));
    if (ok) await offers.reload();
  };
  const makeGroup = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act.run(() =>
      post('/checkout/coupon-groups', { name, storeIds: [org!.organization.id, ...picked] }),
    );
    if (ok) await group.reload();
  };
  const others = (owned.data?.stores ?? []).filter((s) => s.id !== org?.organization.id);
  const bonus = Number(value) - Number(price);

  return (
    <div className="stack">
      <section className="card stack">
        <h2 style={{ margin: 0 }}>{t('Coupon offers')}</h2>
        <span className="muted small">
          {t(
            'Clients pay by transfer and get more to spend, e.g. pay 10,000 get 12,000. The balance never expires and is not paid back in cash.',
          )}
        </span>
        <form className="row wrap" onSubmit={addOffer}>
          <label className="small">
            {t('Client pays')}
            <input
              type="number"
              min={1}
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              style={{ width: 120 }}
            />
          </label>
          <label className="small">
            {t('Client gets')}
            <input
              type="number"
              min={1}
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
              style={{ width: 120 }}
            />
          </label>
          <button disabled={act.busy}>{t('Add offer')}</button>
        </form>
        {bonus > 0 ? (
          <span className="muted small">
            {t('Bonus {n} ({p}%)', { n: won(bonus), p: Math.round((bonus / Number(price)) * 100) })}
          </span>
        ) : null}
        <Loaded state={offers} isEmpty={(d) => !d.offers.length} empty={t('No offers yet.')}>
          {(d) => (
            <div className="list" style={{ padding: 0 }}>
              {d.offers.map((o) => (
                <div key={o.id} className="list-row">
                  <span className="grow">
                    {t('Pay {p}, get {v}', { p: won(o.price), v: won(o.value) })}
                    {o.active ? null : <span className="pill grey">{t('Off')}</span>}
                  </span>
                  <button
                    type="button"
                    className="ghost small"
                    onClick={() => void toggle(o.id, !o.active)}
                  >
                    {o.active ? t('Turn off') : t('Turn on')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </Loaded>
      </section>
      <section className="card stack" data-testid="coupon-group">
        <h2 style={{ margin: 0 }}>{t('Share coupons between your stores')}</h2>
        <Loaded state={group}>
          {(d) =>
            d.group ? (
              <div className="stack">
                <b>{d.group.name}</b>
                <span className="muted small">
                  {t('A balance bought at any of these stores works at all of them:')}
                </span>
                <div className="row wrap">
                  {d.group.stores.map((s) => (
                    <span key={s.id} className="pill">
                      {s.name}
                    </span>
                  ))}
                </div>
              </div>
            ) : others.length ? (
              <form className="stack" onSubmit={makeGroup}>
                <span className="muted small">
                  {t(
                    'Only stores you own can share coupons. Pick the ones that share with this store.',
                  )}
                </span>
                <input
                  required
                  placeholder={t('Group name, e.g. Halal Marts')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                {others.map((s) => (
                  <label key={s.id} className="row">
                    <input
                      type="checkbox"
                      checked={picked.includes(s.id)}
                      onChange={(e) =>
                        setPicked(
                          e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id),
                        )
                      }
                    />
                    {s.name}
                  </label>
                ))}
                <button disabled={act.busy || !picked.length}>{t('Share coupons')}</button>
              </form>
            ) : (
              <span className="muted small">
                {t(
                  'This store keeps its own coupon balance. An owner of two or more stores can share coupons between them.',
                )}
              </span>
            )
          }
        </Loaded>
      </section>
      <ErrorNote error={act.error} />
    </div>
  );
}
