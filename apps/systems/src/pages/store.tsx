import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import {
  C,
  Card,
  Empty,
  H2,
  Icon,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  pct,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  won,
  count,
} from '@manorg/app-native';
import { useAgain } from '../lib/again';
import { recentDay, seoulDate } from '../lib/days';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';
import { dayLabel } from '../lib/suppliers';
import { PageTabs, type PageTab } from '../parts/page-tabs';
import { PartnerChat } from '../parts/partner/chat';
import { SharedDocs } from '../parts/partner/docs';
import { OrderCard } from '../parts/selling/order';
import { StoreTerms } from '../parts/stores/store-terms';
import {
  type Customer,
  isOpen,
  mark,
  openByStore,
  type SellerOrder,
  sellerStage,
  type TierOption,
} from '../shared';
import type { PageProps } from './props';

type Tab = 'order' | 'orders' | 'chat' | 'documents' | 'terms';
const TABS: PageTab<Tab>[] = [
  ['order', mark('Next order'), 'truck'],
  ['orders', mark('Orders'), 'orders'],
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
  // The whole name does not fit under an icon; it is the heading inside.
  ['terms', mark('Settings'), 'settings'],
];

/**
 * A distributor's page for one store: the order due next with everything to do on it, the store's
 * other orders, the chat, the documents both share, and what was agreed with it.
 */
export function StorePage({ path, bottom }: PageProps) {
  const id = path.split('?')[0]!.split('/').at(-1)!;
  const admin = useOrg().role === 'admin';
  const go = useOpen();
  const asked = new URLSearchParams(path.split('?')[1] ?? '').get('tab');
  const tabs = TABS.filter(([k]) => k !== 'terms' || admin);
  const [tab, setTab] = useState<Tab>(tabs.find(([k]) => k === asked)?.[0] ?? 'order');
  const list = useLoad<{ items: Customer[] }>('/market/customers');
  const tiers = useLoad<{ items: TierOption[] }>(admin ? '/market/price-tiers' : null);
  // Three weeks back, so an undelivered older order still shows as due.
  const orders = useLoad<{ items: SellerOrder[] }>(
    `/orders?from=${seoulDate(-21)}&to=${seoulDate(41)}&contractor_id=${id}`,
  );
  useAgain(orders.reload);
  const chats = useLoad<{ items: { partnerId: string; unread: number }[] }>('/market/chats');
  const c = list.data?.items.find((x) => x.organization.id === id && x.status === 'approved');
  const mine = openByStore(orders.data?.items ?? []).get(id);
  if (!c)
    return (
      <Page bottom={bottom}>
        <Loaded state={list}>
          {() => (
            <Card>
              <Txt>{t('This store is not in your list.')}</Txt>
              <LinkBtn label={t('Stores')} onPress={() => go('/app/customers')} />
            </Card>
          )}
        </Loaded>
      </Page>
    );
  const head = (
    <>
      <View>
        <H2>{c.organization.name}</H2>
        <Muted>
          {[
            t(c.organization.typeLabel),
            c.tier
              ? t('{name} −{discountPercent}%', {
                  name: c.tier.name,
                  discountPercent: pct(c.tier.discountPercent),
                })
              : null,
            mine
              ? t('Next order {date}', { date: dayLabel(mine.due.deliveryDate) })
              : t('No open order'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Muted>
      </View>
      <PageTabs
        tabs={tabs}
        tab={tab}
        onTab={setTab}
        badges={{
          order: mine?.dueCount ?? 0,
          chat: chats.data?.items.find((x) => x.partnerId === id)?.unread ?? 0,
        }}
      />
    </>
  );
  if (tab === 'chat')
    return (
      <PartnerChat
        partnerId={id}
        name={c.organization.name}
        head={<View style={{ paddingHorizontal: 14, paddingTop: 12, gap: 8 }}>{head}</View>}
        onRead={() => void chats.reload()}
      />
    );
  return (
    <Page
      bottom={bottom}
      testID={`store-${tab}`}
      refresh={
        <RefreshControl
          refreshing={false}
          onRefresh={() => {
            void list.reload();
            void orders.reload();
          }}
        />
      }
    >
      {head}
      {tab === 'order' ? (
        <Loaded state={orders}>
          {(d) =>
            mine ? (
              <>
                <OrderCard
                  key={mine.due.id}
                  o={mine.due}
                  reload={() => void orders.reload()}
                  set={(n) =>
                    orders.setData({ items: d.items.map((x) => (x.id === n.id ? n : x)) })
                  }
                />
                {mine.open.length > 1 ? (
                  <>
                    <H2>{t('Later orders')}</H2>
                    <OrderLinks items={mine.open.slice(1)} />
                  </>
                ) : null}
              </>
            ) : (
              <Card testID="no-due-order">
                <Empty>
                  {t('No open order from {name}. Its next order shows here.', {
                    name: c.organization.name,
                  })}
                </Empty>
              </Card>
            )
          }
        </Loaded>
      ) : tab === 'orders' ? (
        <Loaded state={orders}>{(d) => <AllOrders items={d.items} />}</Loaded>
      ) : tab === 'documents' ? (
        <SharedDocs partnerId={id} />
      ) : (
        <StoreTerms
          key={JSON.stringify([c.tier, c.terms])}
          c={c}
          tiers={tiers}
          onSaved={list.reload}
        />
      )}
    </Page>
  );
}

/** Rows that open each order's own page. */
function OrderLinks({ items }: { items: SellerOrder[] }) {
  const go = useOpen();
  return (
    <List>
      {items.map((o, n) => {
        const [label, tone] = sellerStage(o);
        return (
          <ListRow
            key={o.id}
            first={!n}
            onPress={() => go(`/app/orders/${o.id}`)}
            testID="store-order"
          >
            <View style={{ flex: 1 }}>
              <Txt w={700}>{recentDay(o.deliveryDate)}</Txt>
              <Muted>
                {[count(o.lines.length, 'product'), o.value ? won(o.value.amount) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Muted>
            </View>
            <Row>
              <Pill kind={tone || 'grey'} label={t(label)} />
              <Icon name="right" size={18} color={C.muted} />
            </Row>
          </ListRow>
        );
      })}
    </List>
  );
}

/** Open orders first, then the last three weeks' delivered and cancelled ones, newest first. */
function AllOrders({ items }: { items: SellerOrder[] }) {
  const open = items.filter(isOpen).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  const past = items
    .filter((o) => !isOpen(o))
    .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate));
  return (
    <>
      <H2>{t('Open orders')}</H2>
      {open.length ? <OrderLinks items={open} /> : <Muted>{t('No open orders.')}</Muted>}
      <H2>{t('Order history')}</H2>
      {past.length ? (
        <OrderLinks items={past} />
      ) : (
        <Muted>{t('No delivered orders in the last three weeks.')}</Muted>
      )}
    </>
  );
}
