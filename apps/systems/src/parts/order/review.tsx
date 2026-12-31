import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  ErrorNote,
  good,
  H2,
  Line,
  Muted,
  Notice,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  won,
} from '@manorg/app-native';
import { seoulDate } from '../../lib/days';
import type { OrderDraft } from '../../lib/order-draft';
import type { PlacedOrder, SentChange } from '../../lib/placed';
import { boxes, dayLabel, type Supplier } from '../../lib/suppliers';
import type { Unit } from '../../shared';
import { Chips } from '../chips';
import { DateField } from '../date-field';
import { PlacedCard } from './placed';

/** The order before it is placed: the day, the lines, the total and the smallest order. */
export function Review({
  open,
  supplier,
  draft,
  units,
  boxOf,
  placed,
  onClose,
  onPlaced,
  onRefused,
  onSent,
}: {
  open: boolean;
  supplier: Supplier;
  draft: OrderDraft;
  /** Which products are ordered by the item, to leave the boxes out. */
  units: Record<string, Unit>;
  /** Items in a box of the product. */
  boxOf: (productId: string) => number | null | undefined;
  placed: { order: PlacedOrder | null; loading: boolean };
  onClose: () => void;
  onPlaced: () => void;
  onRefused: () => void;
  onSent: (r: SentChange) => void;
}) {
  const act = useAction();
  const [emptying, setEmptying] = useState(false);
  const distributor = supplier.organization.type === 'distributor';
  const days = supplier.nextDeliveryDays.filter((d) => d.open).slice(0, 10);
  const day = days.find((d) => d.date === draft.date);
  const { lines, names, total, date } = draft;
  const min = supplier.terms.minOrderValue ?? null;
  const short = min !== null && total < min;
  const dayOk = distributor ? Boolean(day) : date >= seoulDate();
  const boxText = (id: string, n: number) => {
    const box = boxOf(id);
    return box && n % box === 0 && units[id] !== 'item' ? `${boxes(n / box)} · ` : '';
  };
  const close = () => {
    setEmptying(false);
    onClose();
  };
  const place = async () => {
    const ok = await act.run(async () => {
      await api.post('/orders', {
        providerId: supplier.organization.id,
        deliveryDate: date,
        lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
      });
      return true;
    });
    // Placed meanwhile on another phone: the page then shows that order instead.
    if (!ok) return onRefused();
    good();
    await draft.clear('placed');
    onPlaced();
  };
  return (
    <Sheet
      open={open}
      onClose={() => !act.busy && close()}
      testID="review"
      foot={
        emptying ? null : (
          <>
            <Line strong left={t('Total')} right={won(total)} testID="review-total" />
            {min !== null && !placed.order ? (
              <Notice kind={short ? 'error' : 'ok'}>
                {short
                  ? t('The smallest order is {min}. Add {min2} more.', {
                      min: won(min),
                      min2: won(min - total),
                    })
                  : t('Over the {min} minimum.', { min: won(min) })}
              </Notice>
            ) : null}
            {placed.order ? null : (
              <>
                <ErrorNote error={act.error} />
                <Btn
                  label={t('Place order')}
                  busy={act.busy}
                  disabled={short || !dayOk || placed.loading || !lines.length}
                  onPress={() => void place()}
                  testID="place-order"
                />
              </>
            )}
          </>
        )
      }
    >
      <Row between>
        <H2>{t('Review order')}</H2>
        <Btn small kind="ghost" label={t('Close')} onPress={close} />
      </Row>
      {emptying ? (
        <>
          <Txt>{t('Take all {n} products out of this order?', { n: lines.length })}</Txt>
          <ErrorNote error={draft.error} />
          <Btn
            kind="danger"
            label={t('Cancel all')}
            busy={draft.busy}
            onPress={() => void draft.clear('discarded').then((ok) => ok && close())}
            testID="cancel-all-yes"
          />
          <Btn kind="ghost" label={t('Keep ordering')} onPress={() => setEmptying(false)} />
        </>
      ) : (
        <>
          {distributor ? (
            days.length ? (
              <View style={{ gap: 6 }}>
                <Txt size={14} w={600}>
                  {t('Delivery day')}
                </Txt>
                <Chips
                  items={days.map((d) => ({
                    id: d.date,
                    label: dayLabel(d.date),
                    testID: `day-${d.date}`,
                  }))}
                  on={[date]}
                  onPress={draft.setDate}
                />
                {day ? (
                  <Muted>
                    {t('{day} · order by {date} {time}', {
                      day: dayLabel(day.date),
                      date: dayLabel(day.orderBy.date),
                      time: day.orderBy.time,
                    })}
                  </Muted>
                ) : null}
              </View>
            ) : (
              <Notice kind="error">{t('This supplier has no delivery days for you yet.')}</Notice>
            )
          ) : (
            <DateField label={t('Delivery day')} value={date} onChange={draft.setDate} />
          )}
          {placed.order ? (
            <>
              <PlacedCard
                order={placed.order}
                adding={lines.map(([productId, quantity]) => ({
                  productId,
                  quantity,
                  productName: names[productId]?.name ?? '?',
                }))}
                boxOf={boxOf}
                onSent={onSent}
              />
              <Txt w={700}>{t('New products to add')}</Txt>
            </>
          ) : null}
          {lines.map(([id, n]) => (
            <Row key={id} between>
              <View style={{ flex: 1 }}>
                <Txt w={600}>{names[id]?.name}</Txt>
                <Muted>
                  {boxText(id, n)}
                  {n} × {won(names[id]?.yourPrice)}
                </Muted>
              </View>
              <Txt w={700}>{won((names[id]?.yourPrice ?? 0) * n)}</Txt>
            </Row>
          ))}
          <Btn
            small
            kind="ghost"
            label={t('Cancel all')}
            disabled={act.busy}
            style={{ alignSelf: 'flex-start' }}
            onPress={() => setEmptying(true)}
            testID="cancel-all"
          />
        </>
      )}
    </Sheet>
  );
}
