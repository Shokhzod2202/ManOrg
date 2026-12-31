import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  Card,
  count,
  ErrorNote,
  Field,
  H2,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
} from '@manorg/app-native';
import type { PlacedOrder, SentChange } from '../../lib/placed';
import { boxes, dayLabel } from '../../lib/suppliers';
import { Stepper } from './stepper';

interface NewLine {
  productId: string;
  productName: string;
  quantity: number;
}

/**
 * The store already ordered for this day: its list, with Change the order and Add new products.
 * Both ask the supplier, who accepts or rejects each line. With `adding` (what was just picked)
 * the new products go on top of what was ordered.
 */
export function PlacedCard({
  order,
  adding = [],
  boxOf,
  onAddProducts,
  onSent,
}: {
  order: PlacedOrder;
  adding?: NewLine[];
  boxOf: (productId: string) => number | null | undefined;
  onAddProducts?: () => void;
  onSent: (r: SentChange) => void;
}) {
  const [changing, setChanging] = useState(false);
  const act = useAction();
  const lines = order.lines.filter((l) => l.quantity > 0);
  const pieces = lines.reduce((n, l) => n + l.quantity, 0);
  const add = async () => {
    if (!adding.length) return onAddProducts?.();
    const sum = new Map(lines.map((l) => [l.productId, l.quantity]));
    for (const l of adding) sum.set(l.productId, (sum.get(l.productId) ?? 0) + l.quantity);
    const r = await act.run(() =>
      api.post<SentChange>(`/orders/${order.id}/change-requests`, {
        lines: [...sum].map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (r) onSent(r);
  };
  const amount = (productId: string, n: number) => {
    const box = boxOf(productId);
    return box && n % box === 0 ? `${boxes(n / box)} · ${n}` : String(n);
  };
  return (
    <Card testID="placed-order">
      <Row between style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <H2>{t('Order is Already Placed!')}</H2>
          <Muted>
            {t('For {day} · {items} · {pieces}', {
              day: dayLabel(order.deliveryDate),
              items: count(lines.length, 'item'),
              pieces: count(pieces, 'piece'),
            })}
          </Muted>
        </View>
        {order.openChangeRequestIds?.length ? (
          <Pill kind="warn" label={t('Change waiting')} />
        ) : null}
      </Row>
      {changing ? (
        <ChangeOrder
          order={order}
          extra={adding}
          onSent={onSent}
          onDone={() => setChanging(false)}
        />
      ) : (
        <>
          <Txt size={14}>
            {adding.length
              ? t('Add the products you picked to this order, or change it.')
              : t('Change this order or add new products to it. {name} confirms each change.', {
                  name: order.provider.name,
                })}
          </Txt>
          <Row wrap>
            <Btn
              small
              kind="ghost"
              label={t('Change the order')}
              disabled={act.busy}
              onPress={() => setChanging(true)}
              testID="placed-change"
            />
            <Btn
              small
              label={
                adding.length
                  ? t('Add new products ({n})', { n: adding.length })
                  : t('Add new products')
              }
              busy={act.busy}
              onPress={() => void add()}
              testID="placed-add"
            />
          </Row>
          {lines.map((l) => (
            <Row key={l.productId} between>
              <Txt size={14} style={{ flex: 1 }}>
                {l.productName}
              </Txt>
              <Txt size={14} w={700}>
                {amount(l.productId, l.quantity)}
              </Txt>
            </Row>
          ))}
          <ErrorNote error={act.error} />
        </>
      )}
    </Card>
  );
}

/** The quantities start at what was ordered, with the products just picked on top; 0 removes. */
function ChangeOrder({
  order,
  extra,
  onDone,
  onSent,
}: {
  order: PlacedOrder;
  extra: NewLine[];
  onDone: () => void;
  onSent: (r: SentChange) => void;
}) {
  const [rows, setRows] = useState<NewLine[]>(() => {
    const all = order.lines.map((l) => ({ ...l }));
    for (const e of extra) {
      const had = all.find((l) => l.productId === e.productId);
      if (had) had.quantity += e.quantity;
      else all.push({ ...e });
    }
    return all;
  });
  const [note, setNote] = useState('');
  const act = useAction();
  const had = new Map(order.lines.map((l) => [l.productId, l.quantity]));
  const changed = rows.some((l) => had.get(l.productId) !== l.quantity);
  const set = (id: string, n: number) =>
    setRows((was) => was.map((l) => (l.productId === id ? { ...l, quantity: Math.max(0, n) } : l)));
  const send = async () => {
    const r = await act.run(() =>
      api.post<SentChange>(`/orders/${order.id}/change-requests`, {
        lines: rows
          .filter((l) => l.quantity > 0)
          .map(({ productId, quantity }) => ({ productId, quantity })),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    );
    if (!r) return;
    onSent(r);
    onDone();
  };
  return (
    <View style={{ gap: 10 }} testID="request-change">
      <Muted>
        {t(
          'Set 0 to remove an item. {name} accepts or rejects each line; more of an item can be accepted by their staff, less only by their admin.',
          { name: order.provider.name },
        )}
      </Muted>
      {rows.map((l) => (
        <Row key={l.productId} between>
          <Txt size={14} style={{ flex: 1 }}>
            {l.productName}
          </Txt>
          <Stepper
            name={l.productName}
            label={t('Quantity {names}', { names: l.productName })}
            value={l.quantity}
            onType={(n) => set(l.productId, n)}
            onStep={(d) => set(l.productId, l.quantity + d)}
          />
        </Row>
      ))}
      <Field
        label={`${t('Note for')} ${order.provider.name} ${t('(optional)')}`}
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
      />
      <ErrorNote error={act.error} />
      <Row>
        <Btn style={{ flex: 1 }} kind="ghost" label={t('Cancel')} onPress={onDone} />
        <Btn
          style={{ flex: 1 }}
          label={t('Send change request')}
          busy={act.busy}
          disabled={!changed}
          onPress={() => void send()}
          testID="change-send"
        />
      </Row>
    </View>
  );
}
