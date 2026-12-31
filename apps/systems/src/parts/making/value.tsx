import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { C, Card, db, H2, Icon, LinkBtn, Muted, Pill, Row, t, Txt, won } from '@manorg/app-native';
import { recentDay } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { anyDelivered, type DueNext } from '../../shared';
import type { Board } from './views';

const OPEN = 'orders.value';
interface Part {
  key: string;
  name: string;
  detail?: string;
  amount: number | null;
}

/** What the orders are worth, folded into one line so the board stays clean. Admins' money only. */
export function OrderValue({
  data,
  board,
  date,
  whose,
}: {
  data: DueNext;
  board: Board;
  date: string | null;
  /** One person's products are on the board. */
  whose: string | null;
}) {
  const go = useOpen();
  const [open, setOpen] = useState(() => db.get(OPEN) === '1');
  if (board.value === null || !board.orders.length) return null;
  const store = board.contractors.find((c) => c.id === board.picked)?.name;
  const title =
    whose !== null
      ? t("Value of {name}'s products", { name: whose })
      : store
        ? t("Value of {name}'s order", { name: store })
        : date
          ? t('Value of orders for {date}', { date: recentDay(date) })
          : t('Value of all orders due next');
  const people = whose === null && !store ? (data.byEmployee ?? []) : [];
  return (
    <Card testID="orders-value">
      <Pressable
        testID="orders-value-open"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          setOpen(!open);
          db.set(OPEN, open ? null : '1');
        }}
        style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Txt w={600}>{title}</Txt>
          <H2>{won(board.value)}</H2>
          <Muted>
            {date && anyDelivered(board.orders)
              ? t('ordered amounts at today’s prices; Deliveries has the real amounts')
              : t('estimate until delivered')}
          </Muted>
        </View>
        <Icon name={open ? 'down' : 'right'} size={18} color={C.muted} />
      </Pressable>
      {board.unpriced ? (
        <Row>
          <Pill kind="warn" label={t('{n} without a price', { n: board.unpriced })} />
        </Row>
      ) : null}
      {open ? (
        <>
          <Parts
            head={t('By store')}
            rows={board.orders.map((o) => ({
              key: o.orderId,
              name: o.contractor.name,
              detail: board.dates.length > 1 ? recentDay(o.deliveryDate) : undefined,
              amount: o.amount,
            }))}
          />
          {people.length ? (
            <Parts
              head={t('By employee')}
              note={t('A shared product counts in full for each person.')}
              rows={people.map((e) => ({
                key: e.employee.id,
                name: e.employee.name,
                amount: e.amount,
              }))}
            />
          ) : null}
          <Parts
            head={t('By product')}
            rows={board.totals.map((x) => ({
              key: x.productId,
              name: x.productName,
              detail: x.unitPrice === null ? t('no price') : `${x.quantity} × ${won(x.unitPrice)}`,
              amount: x.amount,
            }))}
          />
          {board.unpriced ? (
            <View>
              <Muted>{t('Products without a price count as ₩0.')}</Muted>
              <LinkBtn label={t('Set prices in Products')} onPress={() => go('/app/products')} />
            </View>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

function Parts({ head, rows, note }: { head: string; rows: Part[]; note?: string }) {
  return (
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
      <Txt size={13} w={700} color={C.muted}>
        {head}
      </Txt>
      {rows.map((r) => (
        <Row key={r.key} between>
          <View style={{ flex: 1 }}>
            <Txt>{r.name}</Txt>
            {r.detail ? <Muted>{r.detail}</Muted> : null}
          </View>
          <Txt w={700}>{r.amount === null ? '—' : won(r.amount)}</Txt>
        </Row>
      ))}
      {note ? <Muted>{note}</Muted> : null}
    </View>
  );
}
