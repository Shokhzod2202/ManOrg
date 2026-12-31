import { useEffect, useRef, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import {
  C,
  Card,
  Empty,
  everyWhileInFront,
  H1,
  Icon,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  Pill,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import { useAgain } from '../lib/again';
import { seoulDate } from '../lib/days';
import { useOpen } from '../lib/open';
import { DayNav } from '../parts/checkout/bits';
import { CorrectionsWaiting } from '../parts/invoices/corrections';
import { type DeliveryContractor, OneDelivery } from '../parts/making/delivery';
import { DELIVERY_STAGE, type DeliveryRow, type DueNext } from '../shared';
import type { PageProps } from './props';

/** A producer's Deliveries: one day's stores, or one store's delivery to record. */
export function Deliveries(props: PageProps) {
  const q = new URLSearchParams(props.path.split('?')[1] ?? '');
  const store = q.get('contractor');
  return store ? (
    <OneDelivery id={store} date={q.get('date')} bottom={props.bottom} />
  ) : (
    <DayOfDeliveries {...props} asked={q.get('date')} />
  );
}

function DayOfDeliveries({ bottom, inTab, asked }: PageProps & { asked: string | null }) {
  const go = useOpen();
  // It opens on the delivery due next, not the calendar day, until the person chooses a day.
  const chosen = useRef(asked !== null);
  const [date, setDate] = useState(asked);
  const due = useLoad<DueNext>(asked ? null : '/orders/due-next');
  const next = due.data?.orders[0]?.deliveryDate;
  const settled = Boolean(due.data || due.error);
  useEffect(() => {
    if (!chosen.current && settled) setDate(next ?? seoulDate());
  }, [next, settled]);
  const stores = useLoad<{ items: DeliveryContractor[] }>('/contractors');
  const list = useLoad<{ items: DeliveryRow[] }>(
    date ? `/deliveries?from=${date}&to=${date}` : null,
  );
  const reload = list.reload;
  useAgain(reload);
  useEffect(() => everyWhileInFront(30_000, () => void reload()), [reload]);
  const [round, setRound] = useState(0);
  const again = () => {
    setRound((n) => n + 1);
    void stores.reload();
    void reload();
  };
  const of = new Map((list.data?.items ?? []).map((d) => [d.contractor.id, d]));
  const pick = (d: string) => {
    chosen.current = true;
    setDate(d);
  };
  return (
    <Page
      bottom={bottom}
      testID="deliveries"
      refresh={<RefreshControl refreshing={false} onRefresh={again} />}
    >
      {inTab ? <H1>{t('Deliveries')}</H1> : null}
      <CorrectionsWaiting key={round} onChanged={() => void reload()} />
      {date ? <DayNav day={date} onDay={pick} ahead /> : null}
      <Loaded state={stores}>
        {(s) =>
          s.items.length ? (
            <Loaded state={list}>
              {() => (
                <List testID="delivery-stores">
                  {[...s.items]
                    .sort((a, b) =>
                      (a.approxTime?.start ?? '99').localeCompare(b.approxTime?.start ?? '99'),
                    )
                    .map((c, i) => {
                      const [label, tone] =
                        DELIVERY_STAGE[of.get(c.contractor.id)?.status ?? 'not_started']!;
                      return (
                        <ListRow
                          key={c.contractor.id}
                          first={!i}
                          testID="delivery-store"
                          onPress={() =>
                            go(`/app/deliveries?contractor=${c.contractor.id}&date=${date}`)
                          }
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            <Txt w={700}>{c.contractor.name}</Txt>
                            <Muted>
                              {c.approxTime
                                ? t('About {start}–{end}', c.approxTime)
                                : t('No time set')}
                            </Muted>
                          </View>
                          <View style={{ maxWidth: '42%' }}>
                            <Pill end kind={tone} label={t(label)} />
                          </View>
                          <Icon name="right" size={18} color={C.muted} />
                        </ListRow>
                      );
                    })}
                </List>
              )}
            </Loaded>
          ) : (
            <Card>
              <Empty>{t('No approved stores yet. Approve applications under People.')}</Empty>
              <LinkBtn label={t('People and teams')} onPress={() => go('/app/people')} />
            </Card>
          )
        }
      </Loaded>
    </Page>
  );
}
