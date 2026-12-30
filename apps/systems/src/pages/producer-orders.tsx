import { useCallback, useState } from 'react';
import { RefreshControl } from 'react-native';
import { Choice, H1, Page, t } from '@manorg/app-native';
import { seoulDate } from '../lib/days';
import { DateField } from '../parts/date-field';
import { OrdersBoard } from '../parts/making/board';
import { ChangesToDecide, SellerChangeHistory } from '../parts/selling/changes';
import type { PageProps } from './props';

/** A producer's Orders: what to make for the next deliveries, or for one chosen day. */
export function ProducerOrdersPage({ bottom }: PageProps) {
  const [date, setDate] = useState<string | null>(null);
  const [days, setDays] = useState<string[] | null>(null);
  const [round, setRound] = useState(0);
  const again = () => setRound((n) => n + 1);
  const onDays = useCallback((d: string[]) => setDays(d), []);
  return (
    <Page
      bottom={bottom}
      testID="producer-orders"
      refresh={<RefreshControl refreshing={false} onRefresh={again} />}
    >
      <H1>{t('Orders')}</H1>
      <Choice
        label={t('Which orders')}
        value={date === null ? 'next' : 'day'}
        onChange={(v) => setDate(v === 'next' ? null : seoulDate())}
        options={[
          { id: 'next', label: t('Due next') },
          { id: 'day', label: t('Delivery date') },
        ]}
      />
      {date === null ? null : (
        <DateField
          label={t('Delivery date')}
          value={date}
          onChange={(d) => d && setDate(d)}
          testID="board-date"
        />
      )}
      <ChangesToDecide key={`c${round}`} onChanged={again} />
      <OrdersBoard key={`b${round}`} date={date} onDays={onDays} />
      <SellerChangeHistory key={`h${round}`} onChanged={again} days={date ? [date] : days} />
    </Page>
  );
}
