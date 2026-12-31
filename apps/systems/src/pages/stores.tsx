import { useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  Empty,
  ErrorNote,
  Field,
  good,
  H1,
  H2,
  Icon,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  type IconName,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import { useAgain } from '../lib/again';
import { seoulDate } from '../lib/days';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';
import { dayLabel } from '../lib/suppliers';
import { termsText } from '../lib/terms-text';
import { Chips } from '../parts/chips';
import { type TermsAnswer, TermsForm } from '../parts/stores/terms-form';
import {
  byDue,
  type Customer,
  inStoreSet,
  matchesSearch,
  openByStore,
  type SellerOrder,
  type StoreFilter,
  type StoreGroup,
  storeMatches,
  type TierOption,
} from '../shared';
import type { PageProps } from './props';

/** The stores that buy from this distributor: who asks to, then everyone, the next due on top. */
export function Stores({ bottom }: PageProps) {
  const admin = useOrg().role === 'admin';
  const go = useOpen();
  const list = useLoad<{ items: Customer[] }>('/market/customers');
  const tiers = useLoad<{ items: TierOption[] }>('/market/price-tiers');
  const groups = useLoad<{ items: StoreGroup[] }>(admin ? '/market/store-groups' : null);
  const chats = useLoad<{ items: { partnerId: string; unread: number }[] }>('/market/chats');
  const orders = useLoad<{ items: SellerOrder[] }>(
    `/orders?from=${seoulDate(-21)}&to=${seoulDate(41)}`,
  );
  useAgain(orders.reload);
  const due = useMemo(() => openByStore(orders.data?.items ?? []), [orders.data]);
  const act = useAction();
  const [q, setQ] = useState('');
  const reload = () => {
    void list.reload();
    void tiers.reload();
    void orders.reload();
    void chats.reload();
  };
  const accept = (c: Customer, v: TermsAnswer) =>
    act.run(async () => {
      await api.post(`/applications/${c.linkId}/approve`);
      await api.put(`/market/customers/${c.linkId}/terms`, v);
      good();
      await list.reload();
    });
  const decline = (c: Customer) =>
    act.run(async () => {
      await api.post(`/applications/${c.linkId}/reject`);
      await list.reload();
    });
  return (
    <Page
      bottom={bottom}
      testID="stores"
      refresh={<RefreshControl refreshing={false} onRefresh={reload} />}
    >
      <H1>{t('Stores')}</H1>
      <Field
        label={t('Search stores')}
        value={q}
        onChangeText={setQ}
        autoCorrect={false}
        returnKeyType="search"
        testID="store-search"
      />
      <ErrorNote error={act.error} />
      <Loaded
        state={list}
        isEmpty={(d) => !d.items.length}
        empty={t('No stores yet. Send your join link from More → Store settings.')}
      >
        {(d) => (
          <>
            {d.items
              .filter((x) => x.status === 'pending')
              .map((x) => (
                <Card
                  key={x.linkId}
                  testID="request"
                  style={{ borderWidth: 1.5, borderColor: C.gold }}
                >
                  <View>
                    <H2>{t('{name} wants to order', { name: x.organization.name })}</H2>
                    <Muted>{t('Choose its price tier and delivery days.')}</Muted>
                  </View>
                  <TermsForm
                    tiers={tiers.data?.items ?? []}
                    tierId={null}
                    terms={x.terms}
                    submit={t('Accept')}
                    busy={act.busy}
                    onSubmit={(v) => void accept(x, v)}
                  />
                  <Btn
                    kind="ghost"
                    label={t('Decline')}
                    disabled={act.busy}
                    onPress={() => void decline(x)}
                    testID="request-decline"
                  />
                </Card>
              ))}
            <StoreList
              stores={d.items.filter((x) => x.status === 'approved')}
              tiers={tiers.data?.items ?? []}
              groups={(groups.data?.items ?? []).filter((g) => !g.archived)}
              due={due}
              unreadOf={(id) => chats.data?.items.find((x) => x.partnerId === id)?.unread ?? 0}
              q={q}
            />
          </>
        )}
      </Loaded>
      {admin && list.data ? (
        <LinkBtn
          label={t('Store settings')}
          onPress={() => go('/app/customers/settings')}
          testID="store-settings"
        />
      ) : null}
    </Page>
  );
}

/**
 * One row of filters (order status, price tiers, store groups), then the stores. An order status
 * and one tier or group work together; All clears both. Each chip counts what it would show.
 */
function StoreList({
  stores,
  tiers,
  groups,
  due,
  unreadOf,
  q,
}: {
  stores: Customer[];
  tiers: TierOption[];
  groups: StoreGroup[];
  due: ReturnType<typeof openByStore>;
  unreadOf: (id: string) => number;
  q: string;
}) {
  const go = useOpen();
  const [filter, setFilter] = useState<StoreFilter>('all');
  const [set, setSet] = useState('');
  const today = seoulDate();
  const found = stores
    .filter((x) => matchesSearch(q, [x.organization.name, x.tier?.name]))
    .sort(byDue(due));
  const kept = (f: StoreFilter, key: string) =>
    found.filter((x) => storeMatches(f, due.has(x.organization.id)) && inStoreSet(x, key, groups));
  const shown = kept(filter, set);
  const sets = [
    ...tiers
      .filter((tr) => stores.some((x) => x.tier?.id === tr.id))
      .map((tr) => ({ id: `tier:${tr.id}`, name: tr.name })),
    ...groups.map((g) => ({ id: `group:${g.id}`, name: g.name })),
  ];
  const line = (x: Customer) => {
    const d = due.get(x.organization.id);
    if (!d) return `${termsText(x.terms)}${x.storeApproval ? t(' · approves each delivery') : ''}`;
    const date = dayLabel(d.due.deliveryDate);
    return [
      d.due.deliveryDate < today
        ? t('Late, due {date}', { date })
        : t('Next order {date}', { date }),
      d.due.value ? won(d.due.value.amount) : null,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  return (
    <>
      <Chips
        slide
        items={[
          { id: 'all', label: `${t('All')} ${found.length}`, testID: 'stores-all' },
          {
            id: 'due',
            label: `${t('Order due')} ${kept('due', set).length}`,
            testID: 'stores-due',
          },
          {
            id: 'none',
            label: `${t('No order')} ${kept('none', set).length}`,
            testID: 'stores-none',
          },
          ...sets.map((s) => ({
            id: s.id,
            label: `${s.name} ${kept(filter, s.id).length}`,
            testID: 'stores-set',
          })),
        ]}
        on={[...(filter === 'all' ? (set ? [] : ['all']) : [filter]), set]}
        onPress={(id) => {
          if (id === 'all') {
            setFilter('all');
            setSet('');
          } else if (id === 'due' || id === 'none') setFilter(filter === id ? 'all' : id);
          else setSet(set === id ? '' : id);
        }}
      />
      {shown.length ? (
        <List testID="store-list">
          {shown.map((x, n) => {
            const d = due.get(x.organization.id);
            const unread = unreadOf(x.organization.id);
            return (
              <ListRow
                key={x.linkId}
                first={!n}
                onPress={() => go(`/app/customers/${x.organization.id}`)}
                testID="store-row"
              >
                <Icon name="store" size={22} color={C.main} />
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{x.organization.name}</Txt>
                  <Muted color={d && d.due.deliveryDate < today ? C.red : C.muted}>{line(x)}</Muted>
                </View>
                {unread ? (
                  <Count icon="chat" n={unread} label={t('{n} unread', { n: unread })} />
                ) : null}
                {d ? (
                  <Count
                    icon="orders"
                    n={d.dueCount}
                    label={t('{n} open orders', { n: d.dueCount })}
                    loud
                  />
                ) : null}
                <Icon name="right" size={18} color={C.muted} />
              </ListRow>
            );
          })}
        </List>
      ) : (
        <Empty>{q ? t('No store matches.') : t('No stores here.')}</Empty>
      )}
    </>
  );
}

/** What waits at one store: an icon and how many. */
function Count({
  icon,
  n,
  label,
  loud,
}: {
  icon: IconName;
  n: number;
  label: string;
  loud?: boolean;
}) {
  const ink = loud ? C.red : C.muted;
  return (
    <View accessible accessibilityLabel={label}>
      <Row
        gap={4}
        style={{
          borderRadius: 12,
          paddingHorizontal: 8,
          minHeight: 24,
          backgroundColor: loud ? C.redSoft : C.greySoft,
        }}
      >
        <Icon name={icon} size={14} color={ink} />
        <Txt size={12} w={700} color={ink}>
          {n}
        </Txt>
      </Row>
    </View>
  );
}
