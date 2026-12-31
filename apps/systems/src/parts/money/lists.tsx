import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import {
  Btn,
  C,
  Card,
  Icon,
  Line,
  List,
  ListRow,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  won,
} from '@manorg/app-native';
import { dayText, recentDay, seoulDate } from '../../lib/days';
import {
  EVENT_STATUS,
  type FinanceDelivery,
  type FinanceEvent,
  type Payment,
  type Period,
  type PeriodChoice,
  type Range,
  toConfirm,
  type Totals,
} from '../../shared';
import { ConfirmLogged, PaymentRow } from './payments';

/** Payments the supplier logged, first on the page: only this store can confirm them. */
export function PleaseConfirm({
  payments,
  text,
  onDone,
}: {
  payments: Payment[];
  text: string;
  onDone: (said: string) => void;
}) {
  const list = payments.filter(toConfirm);
  if (!list.length) return null;
  return (
    <Card testID="please-confirm" style={{ paddingHorizontal: 0, paddingBottom: 4 }}>
      <View style={{ paddingHorizontal: 14, gap: 4 }}>
        <Txt w={800} size={18}>
          {t('Please confirm')}
        </Txt>
        <Muted>{text}</Muted>
      </View>
      {list.map((p, n) => (
        <PaymentRow key={p.id} p={p} seller={false} first={n === 0}>
          <ConfirmLogged p={p} onDone={onDone} />
        </PaymentRow>
      ))}
    </Card>
  );
}

/** Which dates: this period or month, the last one, three months. */
export function PeriodPicker({
  value,
  options,
  range,
  onChange,
}: {
  value: PeriodChoice;
  options: [PeriodChoice, string][];
  range: Range;
  onChange: (c: PeriodChoice) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} accessibilityRole="tablist">
        {options.map(([c, label]) => (
          <Btn
            key={c}
            small
            kind={c === value ? 'primary' : 'ghost'}
            style={{ flexGrow: 1, flexBasis: '46%', paddingHorizontal: 6 }}
            label={t(label)}
            onPress={() => onChange(c)}
            testID={`period-${c}`}
          />
        ))}
      </View>
      <Muted>{t('{from} to {to}', { from: dayText(range.from), to: dayText(range.to) })}</Muted>
    </View>
  );
}

/** What is owed now, then what was delivered in the dates next to what was paid. */
export function PeriodCards({ totals }: { totals: Totals }) {
  return (
    <Card testID="period-cards">
      <View>
        <Muted>{t('You owe now')}</Muted>
        <Txt size={28} w={800}>
          {won(totals.outstanding)}
        </Txt>
        <Muted>
          {totals.pendingPayments
            ? t('{pendingPayments} sent, waiting for them to confirm', {
                pendingPayments: won(totals.pendingPayments),
              })
            : t('No payments waiting')}
        </Muted>
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, gap: 4 }}>
        <Line left={t('Delivered in these dates')} right={won(totals.deliveredValue)} />
        <Muted>
          {t('Paid in these dates: {approvedPayments}', {
            approvedPayments: won(totals.approvedPayments),
          })}
        </Muted>
      </View>
    </Card>
  );
}

/** A row that opens its lines under it. */
function Folding({
  title,
  sub,
  right,
  first,
  testID,
  children,
}: {
  title: string;
  sub: string;
  right: ReactNode;
  first: boolean;
  testID?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <ListRow first={first} onPress={() => setOpen(!open)} testID={testID}>
        <View style={{ flex: 1 }}>
          <Txt w={700}>{title}</Txt>
          <Muted>{sub}</Muted>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>{right}</View>
        <Icon name={open ? 'down' : 'right'} size={18} color={C.muted} />
      </ListRow>
      {open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 8 }}>{children}</View>
      ) : null}
    </View>
  );
}

/** Each delivery with its value, what was paid of it and what is left. */
export function DeliveryValues({ providerId, range }: { providerId: string; range: Range }) {
  const list = useLoad<{ items: FinanceDelivery[] }>(
    `/finance/deliveries?provider_id=${providerId}&from=${range.from}&to=${range.to}`,
  );
  return (
    <Loaded
      state={list}
      isEmpty={(d) => !d.items.length}
      empty={t('No deliveries in these dates.')}
    >
      {(d) => (
        <List testID="delivery-values">
          {d.items.map((x, n) => (
            <Folding
              key={x.id}
              first={n === 0}
              testID="delivery-value"
              title={recentDay(x.deliveryDate)}
              sub={t('{value} · paid {paid}', {
                value: won(x.totalValue),
                paid: won(x.paidValue),
              })}
              right={
                x.remainingValue > 0 ? (
                  <>
                    <Txt w={800}>{won(x.remainingValue)}</Txt>
                    <Muted>{t('left to pay')}</Muted>
                  </>
                ) : (
                  <Pill kind="ok" label={t('Paid')} />
                )
              }
            >
              {x.lines.map((l, i) => (
                <Row key={`${l.productName}${i}`} between>
                  <View style={{ flex: 1 }}>
                    <Txt size={14}>{l.productName}</Txt>
                    <Muted>
                      {l.deliveredQuantity} × {won(l.unitPrice)}
                    </Muted>
                  </View>
                  <Txt size={14} w={700}>
                    {won(l.lineValue)}
                  </Txt>
                </Row>
              ))}
            </Folding>
          ))}
        </List>
      )}
    </Loaded>
  );
}

/** Deliveries, payments and corrections in date order; only a confirmed payment lowers the debt. */
export function MoneyHistory({ providerId, range }: { providerId: string; range: Range }) {
  const list = useLoad<{ items: FinanceEvent[] }>(
    `/finance/history?provider_id=${providerId}&from=${range.from}&to=${range.to}`,
  );
  return (
    <Loaded state={list} isEmpty={(d) => !d.items.length} empty={t('Nothing in these dates.')}>
      {(d) => (
        <List testID="money-history">
          {d.items.map((e, n) => {
            const paid = e.kind === 'payment' && e.status === 'approved';
            const waiting = e.kind === 'payment' && !paid;
            return (
              <ListRow key={`${e.kind}${e.id}`} first={n === 0}>
                <View style={{ flex: 1 }}>
                  <Txt w={700}>
                    {e.kind === 'delivery'
                      ? t('Delivery')
                      : e.kind === 'payment'
                        ? t('Payment, {status}', { status: t(EVENT_STATUS[e.status] ?? e.status) })
                        : t('Correction')}
                  </Txt>
                  <Muted>
                    {recentDay(e.date)}
                    {e.note ? ` · ${e.note}` : ''}
                  </Muted>
                </View>
                <Txt w={waiting ? 500 : 800} color={paid ? C.ok : waiting ? C.muted : C.ink}>
                  {paid ? won(-e.amount) : won(e.amount)}
                </Txt>
              </ListRow>
            );
          })}
        </List>
      )}
    </Loaded>
  );
}

/** The settlement periods with this supplier; unpaid money carries into the next one. */
export function SettlementList({ periods }: { periods: Period[] }) {
  if (!periods.length)
    return (
      <Card>
        <Muted>{t('This supplier has not set settlement dates yet.')}</Muted>
      </Card>
    );
  const today = seoulDate();
  return (
    <List testID="settlement">
      {[...periods]
        .sort((a, b) => b.startDate.localeCompare(a.startDate))
        .map((p, n) => {
          const now = p.startDate <= today && today <= p.endDate;
          const closed = p.status === 'closed';
          return (
            <Folding
              key={p.id}
              first={n === 0}
              testID="settlement-row"
              title={t('{from} to {to}', {
                from: recentDay(p.startDate),
                to: recentDay(p.endDate),
              })}
              sub={t('Started owing {opening}', { opening: won(p.openingBalance) })}
              right={
                <>
                  <Txt w={800}>{won(p.closingBalance)}</Txt>
                  <Pill
                    end
                    kind={closed ? 'ok' : now ? 'warn' : 'grey'}
                    label={closed ? t('Closed') : now ? t('Now') : t('Not started')}
                  />
                </>
              }
            >
              <Line left={t('Owed at the start')} right={won(p.openingBalance)} />
              <Line left={t('Delivered')} right={`+ ${won(p.deliveredValue)}`} />
              {p.adjustments ? <Line left={t('Corrections')} right={won(p.adjustments)} /> : null}
              <Line left={t('Paid')} right={`− ${won(p.approvedPayments)}`} />
              <Line
                strong
                left={closed ? t('Owed at the close') : t('Owed so far')}
                right={won(p.closingBalance)}
              />
            </Folding>
          );
        })}
    </List>
  );
}
