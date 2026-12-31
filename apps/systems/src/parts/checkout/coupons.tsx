import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  Card,
  Choice,
  dayMonth,
  ErrorNote,
  good,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import { seoulDate } from '../../lib/days';
import {
  COUPON_FILTERS,
  COUPON_PERIODS,
  COUPON_STATE,
  type CouponFilter,
  type CouponItem,
  type CouponOrders,
  type CouponPeriod,
  shiftPeriod,
} from '../../shared';
import { Chips } from '../chips';
import { PayHead, ProofView, Stepper, Sums, Told, Why } from './bits';

const dayOf = (d: string) => dayMonth(`${d}T03:00:00Z`);

/** Coupons clients bought: first those a bank message approved, to look at once; then the history. */
export function Coupons({ onChange }: { onChange: () => void }) {
  const today = seoulDate();
  const [period, setPeriod] = useState<CouponPeriod>('day');
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState<CouponFilter>('all');
  const history = useLoad<CouponOrders>(
    `/checkout/coupon-orders?period=${period}&day=${day}&filter=${filter}`,
  );
  const glance = useLoad<CouponOrders>('/checkout/coupon-orders?filter=to_glance');
  const held = useLoad<CouponOrders>('/checkout/coupon-orders?filter=on_hold');
  const reload = async () => {
    await Promise.all([history.reload(), glance.reload(), held.reload()]);
    onChange();
  };
  const open = [...(glance.data?.items ?? []), ...(held.data?.items ?? [])];
  const latest = shiftPeriod(day, period, 1) > today;
  const h = history.data;
  return (
    <>
      <H2>{t('Coupon purchases')}</H2>
      {open.length ? (
        <>
          <View>
            <Txt w={700}>
              {t('To glance at')} · {open.length}
            </Txt>
            <Muted>
              {t(
                'A bank message approved these on their own. Compare each with your bank app. Nothing here takes coupon money back.',
              )}
            </Muted>
          </View>
          {open.map((i) => (
            <CouponRow key={i.id} item={i} onChange={reload} />
          ))}
        </>
      ) : glance.data && held.data ? (
        <Muted testID="coupon-glance-empty">
          {t('Nothing to glance at. Every coupon a bank message approved has been looked at.')}
        </Muted>
      ) : null}
      <Choice<CouponPeriod>
        label={t('Period')}
        options={COUPON_PERIODS.map((p) => ({ id: p.id, label: t(p.label) }))}
        value={period}
        onChange={setPeriod}
      />
      <Stepper
        text={h ? (h.from === h.to ? dayOf(h.from) : `${dayOf(h.from)} – ${dayOf(h.to)}`) : ''}
        onBack={() => setDay(shiftPeriod(day, period, -1))}
        onNext={latest ? undefined : () => setDay(shiftPeriod(day, period, 1))}
      />
      {day !== today ? <LinkBtn label={t('Back to today')} onPress={() => setDay(today)} /> : null}
      {h ? (
        <Sums
          testID="coupon-summary"
          items={[
            [won(h.summary.received), t('Received · {n} coupons', { n: h.summary.bought })],
            [won(h.summary.valueGiven), t('Value given')],
            [won(h.summary.used), t('Used')],
            [won(h.summary.unused), t('Still unused')],
          ]}
        />
      ) : null}
      <Muted>
        {t(
          'Received and value given count coupons approved in this period. Used is coupon money spent in this period; still unused is what clients hold today.',
        )}
      </Muted>
      <Chips
        items={COUPON_FILTERS.map((f) => ({ id: f.id, label: t(f.label) }))}
        on={[filter]}
        onPress={(id) => setFilter(id as CouponFilter)}
      />
      <Loaded
        state={history}
        isEmpty={(d) => !d.items.length}
        empty={t('No coupons were bought in this period.')}
      >
        {(d) => (
          <>
            {d.items.map((i) => (
              <CouponRow key={i.id} item={i} onChange={reload} />
            ))}
          </>
        )}
      </Loaded>
    </>
  );
}

function CouponRow({ item: i, onChange }: { item: CouponItem; onChange: () => Promise<void> }) {
  const act = useAction();
  const [asking, setAsking] = useState(false);
  const send = async (result: 'looks_right' | 'something_wrong', note?: string) => {
    const ok = await act.run(async () => {
      await api.post(`/checkout/coupon-orders/${i.id}/glance`, {
        result,
        ...(note ? { note } : {}),
      });
      return true;
    });
    if (!ok) return;
    good();
    setAsking(false);
    await onChange();
  };
  const state = COUPON_STATE[i.state];
  return (
    <Card testID="coupon-row">
      <PayHead
        client={i.client}
        sub={`${t('Coupon {value}', { value: won(i.value) })} · ${t('sent {time}', { time: when(i.sentAt) })}`}
        amount={i.price}
      />
      <Row wrap gap={6}>
        <Pill kind={state.cls} label={t(state.label)} />
        {i.autoApproved ? (
          <Pill label={i.glancedAt ? t('Bank message · looked at') : t('Bank message')} />
        ) : null}
      </Row>
      {i.sms ? (
        <Told label={t('Bank message')}>
          {i.sms.depositor ?? '—'} · {won(i.sms.amount)} · {when(i.sms.receivedAt)}
        </Told>
      ) : i.senderName ? (
        <Told label={t('Sender name')}>{i.senderName}</Told>
      ) : null}
      {i.amountDiffers && i.sms?.amount != null ? (
        <Row wrap>
          <Pill
            kind="warn"
            label={t('Paid {paid} for {total}', { paid: won(i.sms.amount), total: won(i.price) })}
          />
        </Row>
      ) : null}
      {i.held ? (
        <Txt size={14}>
          {t('On hold by {name}: “{note}”', { name: i.held.by ?? '', note: i.held.note })}
        </Txt>
      ) : null}
      {i.reviewedBy || i.rejectReason ? (
        <Muted>
          {[
            i.reviewedBy
              ? t('{name} decided at {time}', { name: i.reviewedBy, time: when(i.reviewedAt) })
              : null,
            i.rejectReason ? `“${i.rejectReason}”` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Muted>
      ) : null}
      {i.proof ? <ProofView proof={i.proof} /> : null}
      {i.state !== 'to_glance' && i.state !== 'on_hold' ? null : asking ? (
        <Why
          placeholder={t('What looks wrong? e.g. The bank shows a smaller amount')}
          ok={t('Put on hold')}
          busy={act.busy}
          onOk={(note) => void send('something_wrong', note)}
          onBack={() => setAsking(false)}
          testID="coupon-hold-note"
        />
      ) : (
        <Row>
          {i.state === 'to_glance' ? (
            <Btn
              style={{ flex: 1 }}
              kind="ghost"
              label={t('Something’s wrong')}
              onPress={() => setAsking(true)}
              testID="coupon-something-wrong"
            />
          ) : null}
          <Btn
            style={{ flex: 1 }}
            label={t('Looks right')}
            busy={act.busy}
            onPress={() => void send('looks_right')}
            testID="coupon-looks-right"
          />
        </Row>
      )}
      <ErrorNote error={act.error} />
    </Card>
  );
}
