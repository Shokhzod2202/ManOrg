import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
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
  ListRow,
  Loaded,
  Muted,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  useLoadAll,
  won,
} from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import { recentDay, seoulDate } from '../../lib/days';
import { useOpen } from '../../lib/open';
import type { Supplier } from '../../lib/suppliers';
import type { DeliveryRow, Order } from '../../shared';
import { CorrectionsWaiting } from '../invoices/corrections';
import { MyChangesWaiting } from '../invoices/orders';
import { SalesCard } from './sales';

/**
 * A store's Today: what to approve, its sales, its orders, stock near its date and what it owes.
 * A Manager sees no sales and no debt.
 */
export function StoreToday({ admin }: { admin: boolean }) {
  const go = useOpen();
  const [round, setRound] = useState(0);
  const orders = useLoad<{ items: Order[] }>(`/orders?from=${seoulDate()}&to=${seoulDate(7)}`);
  useAgain(orders.reload);
  const placed = (d: { items: Order[] }) => d.items.filter((o) => o.status === 'placed');
  const changed = () => {
    setRound((n) => n + 1);
    void orders.reload();
  };
  return (
    <>
      <ToApprove key={`a${round}`} />
      <CorrectionsWaiting key={`c${round}`} onChanged={changed} />
      <MyChangesWaiting
        supplierOf={(id) => orders.data?.items.find((o) => o.id === id)?.provider.name}
      />
      {admin ? <SalesCard /> : null}
      <Card testID="orders-this-week">
        <Row between>
          <H2 style={{ flex: 1 }}>{t('Your orders this week')}</H2>
          <Btn small label={t('New order')} onPress={() => go('/app/order')} testID="new-order" />
        </Row>
        <Loaded
          state={orders}
          isEmpty={(d) => !placed(d).length}
          empty={t('No orders for the next 7 days yet.')}
        >
          {(d) => (
            <View style={{ marginHorizontal: -14 }}>
              {placed(d)
                .slice(0, 6)
                .map((o, n) => (
                  <ListRow key={o.id} first={!n} onPress={() => go('/app/invoices')}>
                    <View style={{ flex: 1 }}>
                      <Txt w={700}>{o.provider.name}</Txt>
                      <Muted>
                        {`${recentDay(o.deliveryDate)} · ${count(o.lines.length, 'item')}`}
                      </Muted>
                    </View>
                    <Icon name="right" size={20} color={C.muted} />
                  </ListRow>
                ))}
            </View>
          )}
        </Loaded>
      </Card>
      <Row gap={12} style={{ alignItems: 'stretch' }}>
        <Expiring />
        {admin ? <Owed /> : null}
      </Row>
    </>
  );
}

/** Deliveries a supplier asks the store to approve: what came, and one tap to record it. */
function ToApprove() {
  // Up to 31 days ahead too: a supplier may complete a delivery before its day.
  const list = useLoad<{ items: DeliveryRow[] }>(
    `/deliveries?from=${seoulDate(-31)}&to=${seoulDate(31)}&status=completed`,
  );
  const act = useAction();
  const [doing, setDoing] = useState<string | null>(null);
  const waiting = (list.data?.items ?? [])
    .filter((d) => d.status === 'completed' && d.id)
    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  if (!waiting.length && !act.error) return null;
  const approve = (id: string) => {
    setDoing(id);
    return act.run(async () => {
      await api.post(`/deliveries/${id}/confirm`);
      good();
      await list.reload();
    });
  };
  return (
    <Card testID="to-approve">
      <View>
        <H2>{t('Deliveries to approve')}</H2>
        <Muted>{t('Check what came, then approve. It is then recorded.')}</Muted>
      </View>
      {waiting.map((d) => (
        <Row key={d.id} between gap={10}>
          <View style={{ flex: 1 }}>
            <Txt w={700}>{d.provider.name}</Txt>
            <Muted>
              {[
                recentDay(d.deliveryDate),
                count(d.lines.length, 'item'),
                `${d.lines
                  .slice(0, 3)
                  .map((l) => `${l.productName} ${l.deliveredQuantity}`)
                  .join(', ')}${d.lines.length > 3 ? '…' : ''}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Muted>
          </View>
          <Btn
            small
            label={t('Approve')}
            busy={act.busy && doing === d.id}
            disabled={act.busy}
            onPress={() => void approve(d.id as string)}
            testID="approve"
          />
        </Row>
      ))}
      <ErrorNote error={act.error} />
    </Card>
  );
}

/** A figure with where to see more. */
function Stat({
  label,
  value,
  link,
  onPress,
  bad,
  testID,
}: {
  label: string;
  value: ReactNode;
  link: string;
  onPress: () => void;
  bad?: boolean;
  testID: string;
}) {
  return (
    <Card style={{ flex: 1, gap: 2 }} testID={testID}>
      <Muted style={{ flexGrow: 1 }}>{label}</Muted>
      <Txt
        size={22}
        w={800}
        color={bad ? C.red : C.ink}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
      >
        {value}
      </Txt>
      <LinkBtn label={link} onPress={onPress} />
    </Card>
  );
}

/** Batches that expire in 3 days. */
export function Expiring() {
  const go = useOpen();
  const lots = useLoad<{ items: unknown[] }>('/market/stock/expiring?days=3');
  return (
    <Stat
      testID="today-expiring"
      label={t('Expiring in 3 days')}
      value={lots.data ? count(lots.data.items.length, 'lot') : lots.error ? '—' : '…'}
      link={t('Stock')}
      bad={Boolean(lots.data?.items.length)}
      onPress={() => go('/app/inventory?view=expiring')}
    />
  );
}

/** What the store owes, added up over its suppliers: a balance is kept per supplier. */
function Owed() {
  const go = useOpen();
  const suppliers = useLoad<{ items: Supplier[] }>('/market/suppliers');
  const mine = suppliers.data?.items.filter((s) => s.status === 'approved') ?? null;
  const each = useLoadAll<{ totals: { outstanding: number } }>(
    mine?.length ? mine.map((s) => `/finance/summary?provider_id=${s.organization.id}`) : null,
  );
  const sum = each.data?.reduce((n, x) => n + x.totals.outstanding, 0);
  return (
    <Stat
      testID="today-owed"
      label={t('You owe suppliers')}
      value={
        mine && !mine.length
          ? won(0)
          : sum !== undefined
            ? won(sum)
            : suppliers.error || each.error
              ? '—'
              : '…'
      }
      link={t('Invoices')}
      onPress={() => go('/app/invoices')}
    />
  );
}
