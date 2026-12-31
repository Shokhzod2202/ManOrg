import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  count,
  ErrorNote,
  good,
  H2,
  Icon,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import { recentDay, seoulDate } from '../../lib/days';
import { useOpen } from '../../lib/open';
import {
  addDays,
  historyByStore,
  isOpen,
  mondayOf,
  openRange,
  type SellerOrder,
  sellerStage,
} from '../../shared';
import { Stepper } from '../checkout/bits';
import { CorrectionsWaiting } from '../invoices/corrections';
import { ChangesToDecide, SellerChangeHistory } from './changes';

const many = (o: SellerOrder) =>
  [count(o.lines.length, 'product'), o.value ? won(o.value.amount) : null]
    .filter(Boolean)
    .join(' · ');

/**
 * A distributor's work list: new orders on top with Process, then the ones being processed, what
 * waits on stores, and the week's history by store. On Today it stands without the middle part,
 * which is already at the top of that page.
 */
export function SellerOrders({ onToday }: { onToday?: boolean }) {
  const go = useOpen();
  const today = seoulDate();
  const { from, to } = openRange(today);
  const open = useLoad<{ items: SellerOrder[] }>(`/orders?from=${from}&to=${to}`);
  const [week, setWeek] = useState(() => mondayOf(today));
  const history = useLoad<{ items: SellerOrder[] }>(`/orders?from=${week}&to=${addDays(week, 6)}`);
  const [round, setRound] = useState(0);
  const changed = () => {
    setRound((n) => n + 1);
    void open.reload();
    void history.reload();
  };
  useAgain(open.reload);
  const act = useAction();
  const [starting, setStarting] = useState<string | null>(null);
  const process = async (o: SellerOrder) => {
    setStarting(o.id);
    const ok = await act.run(async () => {
      await api.post(`/orders/${o.id}/process`);
      return true;
    });
    setStarting(null);
    if (!ok) return;
    good();
    go(`/app/orders/${o.id}`);
  };
  const waiting = (open.data?.items ?? []).filter(isOpen);
  const fresh = waiting.filter((o) => !o.processingAt);
  const working = waiting.filter((o) => o.processingAt);
  return (
    <>
      <Row between>
        {onToday ? <H2>{t('Orders')}</H2> : <View />}
        <LinkBtn label={t('Order automation')} onPress={() => go('/app/orders/automation')} />
      </Row>
      <ErrorNote error={act.error} />
      <Card testID="new-orders">
        <Row between>
          <H2>{t('New orders')}</H2>
          {fresh.length ? <Pill kind="warn" label={String(fresh.length)} /> : null}
        </Row>
        <Loaded state={open}>
          {() =>
            fresh.length ? (
              <View style={{ gap: 12 }}>
                {fresh.map((o) => (
                  <Row key={o.id} gap={10}>
                    <Pressable
                      style={{ flex: 1, minHeight: 48, justifyContent: 'center' }}
                      accessibilityRole="button"
                      onPress={() => go(`/app/orders/${o.id}`)}
                      testID="new-order"
                    >
                      <Txt w={700}>{o.contractor.name}</Txt>
                      <Muted>
                        {t('Delivery {deliveryDate}', { deliveryDate: recentDay(o.deliveryDate) })}
                      </Muted>
                      <Muted>{many(o)}</Muted>
                    </Pressable>
                    <Btn
                      label={t('Process')}
                      busy={starting === o.id}
                      disabled={act.busy}
                      onPress={() => void process(o)}
                      testID="process-order"
                    />
                  </Row>
                ))}
              </View>
            ) : (
              <Muted>{t('No new orders. New ones appear here first.')}</Muted>
            )
          }
        </Loaded>
      </Card>
      {working.length ? (
        <>
          <H2>{t('Open orders')}</H2>
          <List testID="open-orders">
            {working.map((o, i) => {
              const [label, tone] = sellerStage(o);
              return (
                <ListRow
                  key={o.id}
                  first={i === 0}
                  testID="open-order"
                  onPress={() => go(`/app/orders/${o.id}`)}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt w={700}>{o.contractor.name}</Txt>
                    <Muted>
                      {[
                        t('Delivery {deliveryDate}', { deliveryDate: recentDay(o.deliveryDate) }),
                        o.expectedTime,
                        o.driver?.name,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Muted>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4, maxWidth: '42%' }}>
                    <Pill end kind={tone || 'grey'} label={t(label)} />
                    {o.openChangeRequestIds?.length ? (
                      <Pill end kind="warn" label={t('Change waiting')} />
                    ) : null}
                  </View>
                  <Icon name="right" size={18} color={C.muted} />
                </ListRow>
              );
            })}
          </List>
        </>
      ) : null}
      {onToday ? null : (
        <>
          <CorrectionsWaiting key={`c${round}`} onChanged={changed} />
          <ChangesToDecide key={`w${round}`} onChanged={changed} />
        </>
      )}
      <WeekHistory week={week} onWeek={setWeek} state={history} />
      <SellerChangeHistory key={`h${round}`} onChanged={changed} />
    </>
  );
}

function WeekHistory({
  week,
  onWeek,
  state,
}: {
  week: string;
  onWeek: (w: string) => void;
  state: ReturnType<typeof useLoad<{ items: SellerOrder[] }>>;
}) {
  const go = useOpen();
  const [open, setOpen] = useState<string | null>(null);
  const now = mondayOf(seoulDate());
  const stores = useMemo(() => historyByStore(state.data?.items ?? []), [state.data]);
  return (
    <Card testID="order-history">
      <H2>{t('Order history')}</H2>
      <Stepper
        text={week === now ? t('This week') : `${recentDay(week)} – ${recentDay(addDays(week, 6))}`}
        onBack={() => onWeek(addDays(week, -7))}
        onNext={() => onWeek(addDays(week, 7))}
      />
      {week === now ? null : <LinkBtn label={t('Back to this week')} onPress={() => onWeek(now)} />}
      <Loaded state={state}>
        {() =>
          stores.length ? (
            <View>
              {stores.map(([store, list]) => (
                <View key={store} style={{ borderTopWidth: 1, borderTopColor: C.line }}>
                  <Pressable
                    testID="history-store"
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open === store }}
                    onPress={() => setOpen(open === store ? null : store)}
                    style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  >
                    <View style={{ flex: 1 }}>
                      <Txt w={700}>{store}</Txt>
                      <Muted>{count(list.length, 'order')}</Muted>
                    </View>
                    <Txt w={700}>{won(list.reduce((n, o) => n + (o.value?.amount ?? 0), 0))}</Txt>
                    <Icon name={open === store ? 'down' : 'right'} size={18} color={C.muted} />
                  </Pressable>
                  {open === store
                    ? list.map((o) => {
                        const [label, tone] = sellerStage(o);
                        return (
                          <Pressable
                            key={o.id}
                            accessibilityRole="button"
                            onPress={() => go(`/app/orders/${o.id}`)}
                            style={{
                              minHeight: 52,
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 8,
                              paddingLeft: 12,
                            }}
                          >
                            <View style={{ flex: 1 }}>
                              <Txt>{recentDay(o.deliveryDate)}</Txt>
                              <Muted>{many(o)}</Muted>
                            </View>
                            <Pill kind={tone || 'grey'} label={t(label)} />
                          </Pressable>
                        );
                      })
                    : null}
                </View>
              ))}
            </View>
          ) : (
            <Muted>{t('No delivered orders in this week.')}</Muted>
          )
        }
      </Loaded>
    </Card>
  );
}
