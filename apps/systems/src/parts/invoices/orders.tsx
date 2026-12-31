import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  count,
  ErrorNote,
  Field,
  good,
  H2,
  Icon,
  Line,
  List,
  Muted,
  Notice,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import { dayText, recentDay, seoulDate } from '../../lib/days';
import {
  type Change,
  CHANGE_KIND,
  type ChangeItem,
  changeOutcome,
  mark,
  type Order,
  orderStage,
} from '../../shared';
import { PickSheet } from '../pick-item';
import { Opening, QtyLine } from './bits';

/** Orders from 2 weeks back to 3 weeks ahead. */
export const ordersPath = () => `/orders?from=${seoulDate(-14)}&to=${seoulDate(21)}`;

/** Orders still on their way; a tap shows the lines and the way to ask for a change. */
export function OrderRows({
  orders,
  showSupplier,
  onChanged,
}: {
  orders: Order[];
  showSupplier: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  return (
    <List testID="orders">
      {orders.map((o, n) => {
        const waiting = (o.openChangeRequestIds?.length ?? 0) > 0;
        const canChange = o.status === 'placed' && o.value?.kind !== 'actual';
        const pieces = o.lines.reduce((sum, l) => sum + l.quantity, 0);
        const day = t('Delivery {deliveryDate}', { deliveryDate: recentDay(o.deliveryDate) });
        const many = `${count(o.lines.length, 'item')} · ${count(pieces, 'piece')}`;
        const pills: [string, string][] = [orderStage(o, false)];
        if (waiting) pills.push([mark('Change waiting'), 'warn']);
        return (
          <Opening
            key={o.id}
            first={n === 0}
            testID="order"
            icon="orders"
            title={showSupplier ? o.provider.name : day}
            sub={showSupplier ? `${day} · ${many}` : many}
            amount={o.value?.amount}
            pills={pills}
            open={open === o.id}
            onPress={() => setOpen(open === o.id ? null : o.id)}
          >
            {changing === o.id ? (
              <RequestChange
                order={o}
                onCancel={() => setChanging(null)}
                onDone={() => {
                  setChanging(null);
                  onChanged();
                }}
              />
            ) : (
              <>
                {o.lines.map((l) => (
                  <Line key={l.productId} left={l.productName} right={`× ${l.quantity}`} />
                ))}
                {o.sellerNote ? (
                  <Notice>{`${t('From the supplier:')} ${o.sellerNote}`}</Notice>
                ) : null}
                {o.value ? (
                  <Line
                    muted
                    left={
                      o.value.kind === 'estimate' ? t('Estimate at today’s prices') : t('Delivered')
                    }
                    right={won(o.value.amount)}
                  />
                ) : null}
                {canChange ? (
                  <Btn
                    kind="ghost"
                    label={waiting ? t('Ask for another change') : t('Request a change')}
                    onPress={() => setChanging(o.id)}
                    testID="request-change-open"
                  />
                ) : null}
              </>
            )}
          </Opening>
        );
      })}
    </List>
  );
}

/** Asks to change an order: quantities start at what was ordered, 0 removes, items can be added. */
function RequestChange({
  order,
  onDone,
  onCancel,
}: {
  order: Order;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(order.lines.map((l) => [l.productId, l.quantity])),
  );
  const [names, setNames] = useState<Record<string, string>>(() =>
    Object.fromEntries(order.lines.map((l) => [l.productId, l.productName])),
  );
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState('');
  const act = useAction();
  const catalog = useLoad<{ items: { id: string; name: string; available: boolean }[] }>(
    `/market/suppliers/${order.provider.id}/catalog`,
  );
  const addable = (catalog.data?.items ?? []).filter((i) => i.available && !(i.id in qty));
  const changed =
    order.lines.some((l) => qty[l.productId] !== l.quantity) ||
    Object.keys(qty).length !== order.lines.length;
  const name = order.provider.name;
  const send = () =>
    act.run(async () => {
      await api.post(`/orders/${order.id}/change-requests`, {
        lines: Object.entries(qty)
          .filter(([, q]) => q > 0)
          .map(([productId, quantity]) => ({ productId, quantity })),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      good();
      onDone();
    });
  return (
    <View style={{ gap: 10 }} testID="request-change">
      <Muted>
        {t(
          'Set 0 to remove an item. {name} accepts or rejects each line; more of an item can be accepted by their staff, less only by their admin.',
          { name },
        )}
      </Muted>
      {Object.keys(qty).map((id) => (
        <QtyLine
          key={id}
          name={names[id] ?? t('Item')}
          value={qty[id] ?? 0}
          onChange={(n) => setQty({ ...qty, [id]: n })}
          testID="change-line"
        />
      ))}
      {addable.length ? (
        <Btn
          small
          kind="ghost"
          icon="plus"
          label={t('Add an item')}
          onPress={() => setAdding(true)}
          testID="change-add"
        />
      ) : null}
      <PickSheet
        open={adding}
        title={t('Add an item')}
        items={addable}
        onClose={() => setAdding(false)}
        onPick={(p) => {
          setNames({ ...names, [p.id]: p.name });
          setQty({ ...qty, [p.id]: 1 });
          setAdding(false);
        }}
      />
      <Field
        label={`${t('Note for')} ${name} ${t('(optional)')}`}
        value={note}
        onChangeText={setNote}
        maxLength={500}
        multiline
      />
      <ErrorNote error={act.error} />
      <Btn
        label={t('Send change request')}
        busy={act.busy}
        disabled={!changed}
        onPress={() => void send()}
        testID="change-send"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onCancel} />
    </View>
  );
}

export const ItemLine = ({ i }: { i: ChangeItem }) => (
  <Row wrap gap={6} style={{ flexShrink: 1 }}>
    <Pill kind={i.needsAdmin ? 'warn' : 'grey'} label={t(CHANGE_KIND[i.kind])} />
    <Txt size={14}>
      {i.productName}: {i.fromQuantity} →{' '}
      <Txt size={14} w={800}>
        {i.toQuantity}
      </Txt>
    </Txt>
  </Row>
);

type SupplierOf = (orderId: string) => string | undefined;

/** What this store asked to change and still waits for. */
export function MyChangesWaiting({ supplierOf }: { supplierOf: SupplierOf }) {
  const items =
    useLoad<{ items: Change[] }>('/order-change-requests?status=open').data?.items ?? [];
  if (!items.length) return null;
  return (
    <Card testID="changes-waiting">
      <H2>{t('Your changes waiting')}</H2>
      <Muted>{t('Your supplier accepts or rejects each line. You get a notice.')}</Muted>
      {items.map((c) => (
        <View key={c.id} style={{ gap: 6 }}>
          <Txt w={700}>
            {supplierOf(c.orderId) ?? t('Delivery')} · {dayText(c.deliveryDate)}
          </Txt>
          {c.note ? <Muted>{`“${c.note}”`}</Muted> : null}
          {c.items
            .filter((i) => i.status === 'pending')
            .map((i) => (
              <Row key={i.id} between>
                <ItemLine i={i} />
                <Pill kind="warn" label={t('Waiting')} />
              </Row>
            ))}
        </View>
      ))}
    </Card>
  );
}

/** Every answered change, newest first: what was asked, by whom, and what happened. */
export function MyChangeHistory({ supplierOf }: { supplierOf: SupplierOf }) {
  const [open, setOpen] = useState(false);
  const items =
    useLoad<{ items: Change[] }>('/order-change-requests?status=closed').data?.items ?? [];
  if (!items.length) return null;
  return (
    <Card testID="change-history">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center' }}
      >
        <View style={{ flex: 1 }}>
          <Txt w={700}>{t('Order change history')}</Txt>
          <Muted>{count(items.length, 'change')}</Muted>
        </View>
        <Icon name={open ? 'down' : 'right'} size={18} color={C.muted} />
      </Pressable>
      {open
        ? items.map((c) => (
            <View
              key={c.id}
              style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}
            >
              <Txt w={700}>
                {[supplierOf(c.orderId), dayText(c.deliveryDate)].filter(Boolean).join(' · ')}
              </Txt>
              <Muted>
                {t('asked by')} {c.requestedBy?.name ?? '?'}, {when(c.createdAt)}
                {c.note ? ` · “${c.note}”` : ''}
              </Muted>
              {c.items.map((i) => {
                const [label, tone] = changeOutcome(i);
                return (
                  <Row key={i.id} between>
                    <ItemLine i={i} />
                    <Pill kind={tone} label={t(label)} />
                  </Row>
                );
              })}
            </View>
          ))
        : null}
    </Card>
  );
}
