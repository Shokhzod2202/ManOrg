import { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, type ScrollViewInstance, View } from 'react-native';
import {
  Badge,
  Btn,
  C,
  Card,
  Choice,
  H2,
  Icon,
  ListRow,
  Muted,
  Notice,
  Page,
  Row,
  t,
  Txt,
  useLoad,
  won,
} from '@manorg/app-native';
import { ClientPhones } from '../lib/clients';
import { seoulDate } from '../lib/days';
import { runsIt } from '../lib/menu';
import { useOpen } from '../lib/open';
import { clientOfPath, drawn, placeOfPath } from '../lib/checkout-place';
import { useOrg } from '../lib/session';
import { Chips } from '../parts/chips';
import { ClientChats } from '../parts/checkout/chats';
import { Clients } from '../parts/checkout/clients';
import { Coupons } from '../parts/checkout/coupons';
import { TransferHistory } from '../parts/checkout/history';
import { Sums } from '../parts/checkout/bits';
import { Purchases } from '../parts/checkout/purchases';
import { Refunds } from '../parts/checkout/refunds';
import { Transfers } from '../parts/checkout/transfers';
import { type CouponOrders, type Purchase, shownSubs, type Sub, type Tab } from '../shared';
import { ClientChat, ClientPage } from './client';
import type { PageProps } from './props';

interface Summary {
  waiting: number;
  notChecked: number;
  ready: boolean;
  refundRequests?: number;
  unreadMessages?: number;
  pickup?: boolean;
  pickupOrders?: number;
  ask?: boolean;
  itemRequests?: number;
  payLater?: { on: boolean; owing: number; overdue: number };
}

/**
 * Handheld checkout, with the website's four tabs. Clients pay with their own phone; here the
 * store approves transfers, sees purchases and coupons, and pays back.
 */
export function Checkout(p: PageProps) {
  const org = useOrg();
  const client = clientOfPath(p.path);
  const { sub } = placeOfPath(p.path, org);
  if (client && sub === 'messages') return <ClientChat id={client} />;
  if (client && sub === 'clients') return <ClientPage id={client} bottom={p.bottom} />;
  return <Lists {...p} />;
}

function Lists({ path, bottom }: PageProps) {
  const org = useOrg();
  const go = useOpen();
  const admin = org.role === 'admin';
  const runs = runsIt(org);
  const [at, setAt] = useState(path);
  const { tab, sub, tabs, subs } = placeOfPath(at, org);
  // Pulled down: the open list reads again.
  const [round, setRound] = useState(0);
  const summary = useLoad<Summary>('/checkout/summary');
  const glance = useLoad<CouponOrders>(runs ? '/checkout/coupon-orders?filter=to_glance' : null);
  const s = summary.data;
  const shown = shownSubs(subs, sub, s, runs);
  const toGlance = glance.data?.open?.toGlance ?? 0;
  const unread = s?.unreadMessages ?? 0;
  const pickups = s?.pickupOrders ?? 0;
  const wanted = s?.itemRequests ?? 0;
  const overdue = admin ? (s?.payLater?.overdue ?? 0) : 0;
  const refunds = admin ? (s?.refundRequests ?? 0) : 0;
  const readSummary = summary.reload;
  const readGlance = glance.reload;
  const changed = useCallback(() => {
    void readSummary();
    void readGlance();
  }, [readSummary, readGlance]);
  const badge = (id: Tab | Sub): number =>
    ({
      today: (s?.waiting ?? 0) + toGlance + pickups,
      payments: toGlance + pickups + overdue,
      pickup: pickups,
      later: overdue,
      coupons: toGlance,
      clients: id === 'clients' ? unread + refunds + wanted : 0,
      wanted,
      messages: unread,
      refunds,
    })[id as string] ?? 0;
  const page = useRef<ScrollViewInstance>(null);
  const body = useRef(0);
  const show = (t2: Tab, s2?: Sub) => {
    const next = `/app/checkout?tab=${t2}${s2 ? `&sub=${s2}` : ''}`;
    if (drawn(next, org)) setAt(next);
    else go(next);
  };

  return (
    <ClientPhones runs={runs}>
      <Page
        bottom={bottom}
        testID="checkout"
        scrollRef={page}
        refresh={
          <RefreshControl
            refreshing={false}
            onRefresh={() => {
              setRound((n) => n + 1);
              changed();
            }}
          />
        }
      >
        {admin && s && !s.ready ? (
          <Notice testID="checkout-not-ready">
            <Txt size={14}>{t('Add your bank account so clients can pay by transfer.')}</Txt>
            <Btn small label={t('Set up')} onPress={() => show('setup', 'account')} />
          </Notice>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="tablist">
          {tabs.map((x) => {
            const on = x.id === tab;
            return (
              <Pressable
                key={x.id}
                testID={`co-tab-${x.id}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => show(x.id)}
                style={{
                  flex: 1,
                  minHeight: 48,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: on ? C.main : C.card,
                }}
              >
                <Txt
                  size={13}
                  w={700}
                  color={on ? C.onMain : C.ink}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  maxFontSizeMultiplier={1.2}
                >
                  {t(x.label)}
                </Txt>
                {badge(x.id) ? <Badge n={badge(x.id)} /> : null}
              </Pressable>
            );
          })}
        </View>
        {shown.length > 1 ? (
          <Chips
            slide
            items={shown.map((x) => ({
              id: x.id,
              label: `${t(x.label)}${badge(x.id) && x.id !== 'clients' ? ` · ${badge(x.id)}` : ''}`,
              testID: `co-sub-${x.id}`,
            }))}
            on={sub ? [sub] : []}
            onPress={(id) => show(tab, id as Sub)}
          />
        ) : null}
        <View
          key={round}
          style={{ gap: 12 }}
          onLayout={(e) => {
            body.current = e.nativeEvent.layout.y;
          }}
        >
          {tab === 'today' ? (
            <TodayTab
              admin={admin}
              runs={runs}
              needs={[
                ['pickups', pickups, t('Orders for pickup'), () => show('payments', 'pickup')],
                ['later', overdue, t('Pay later, past their day'), () => show('payments', 'later')],
                ['glance', toGlance, t('Coupons to glance at'), () => show('payments', 'coupons')],
                ['refunds', refunds, t('Refund requests'), () => show('clients', 'refunds')],
                ['messages', unread, t('Unread messages'), () => show('clients', 'messages')],
                ['wanted', wanted, t('Items clients asked for'), () => show('clients', 'wanted')],
              ]}
              waiting={s?.waiting ?? 0}
              onChange={changed}
              scrollTo={(y) =>
                page.current?.scrollTo({ y: Math.max(0, body.current + y - 12), animated: true })
              }
            />
          ) : sub === 'coupons' ? (
            <Coupons onChange={changed} />
          ) : sub === 'clients' ? (
            <Clients />
          ) : sub === 'messages' ? (
            <ClientChats onChange={changed} />
          ) : sub === 'refunds' ? (
            <Refunds onChange={changed} />
          ) : (
            <Purchases admin={admin} />
          )}
        </View>
      </Page>
    </ClientPhones>
  );
}

type Need = [key: string, n: number, label: string, to: () => void];

/** The day's money, then only what needs a person, then the transfers to check. */
function TodayTab({
  admin,
  runs,
  needs,
  waiting,
  onChange,
  scrollTo,
}: {
  admin: boolean;
  runs: boolean;
  needs: Need[];
  waiting: number;
  onChange: () => void;
  scrollTo: (y: number) => void;
}) {
  const list = useRef(0);
  const day = seoulDate();
  const [view, setView] = useState<'check' | 'history'>('check');
  const purchases = useLoad<{ purchases: Purchase[] }>(`/checkout/purchases?day=${day}`);
  const coupons = useLoad<CouponOrders>(
    runs ? `/checkout/coupon-orders?period=day&day=${day}` : null,
  );
  const paid = (purchases.data?.purchases ?? []).filter(
    (p) => p.transferAmount && (p.status === 'paid' || p.status === 'checked'),
  );
  const open = (
    [
      ['transfers', waiting, t('Transfers to check'), () => scrollTo(list.current)],
      ...needs,
    ] as Need[]
  ).filter(([, n]) => n > 0);
  const readPurchases = purchases.reload;
  const readCoupons = coupons.reload;
  const changed = useCallback(() => {
    void readPurchases();
    void readCoupons();
    onChange();
  }, [readPurchases, readCoupons, onChange]);
  return (
    <>
      <Sums
        testID="co-today-money"
        items={[
          [won(paid.reduce((n, p) => n + p.transferAmount, 0)), t('Received by transfer')],
          ...(runs
            ? [
                [
                  won(coupons.data?.summary?.received ?? 0),
                  t('Coupons sold · {n}', { n: coupons.data?.summary?.bought ?? 0 }),
                ] as [string, string],
              ]
            : []),
          [
            t('{n} of {total}', {
              n: paid.filter((p) => p.autoApproved).length,
              total: paid.length,
            }),
            t('Confirmed by bank SMS'),
          ],
        ]}
      />
      <Card testID="co-needs-you" style={{ paddingHorizontal: 0, paddingBottom: 6 }}>
        <Row style={{ paddingHorizontal: 16 }}>
          <H2>{t('Needs you')}</H2>
        </Row>
        {open.map(([key, n, label, to]) => (
          <ListRow key={key} onPress={to} testID={`co-need-${key}`}>
            <Txt w={600} style={{ flex: 1 }}>
              {label}
            </Txt>
            <Txt w={800} color={C.main}>
              {n}
            </Txt>
            <Icon name="right" size={18} color={C.muted} />
          </ListRow>
        ))}
        {open.length ? null : (
          <Muted style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
            {t('Nothing needs you right now.')}
          </Muted>
        )}
      </Card>
      <View
        onLayout={(e) => {
          list.current = e.nativeEvent.layout.y;
        }}
      >
        <Choice<'check' | 'history'>
          label={t('Transfers to check')}
          options={[
            { id: 'check', label: `${t('To check')}${waiting ? ` · ${waiting}` : ''}` },
            { id: 'history', label: t('History') },
          ]}
          value={view}
          onChange={setView}
        />
      </View>
      {view === 'check' ? (
        <Transfers onChange={changed} />
      ) : (
        <TransferHistory admin={admin} onChange={changed} />
      )}
    </>
  );
}
