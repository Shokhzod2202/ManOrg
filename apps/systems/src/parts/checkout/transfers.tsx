import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  Card,
  ErrorNote,
  everyWhileInFront,
  good,
  H2,
  Loaded,
  Muted,
  prove,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import type { CouponOrder, Purchase } from '../../shared';
import { Flags, Lines, PayHead, ProofView, Sender, Why } from './bits';

interface ToCheck {
  purchases: Purchase[];
  couponOrders: CouponOrder[];
  notChecked: { purchases: Purchase[]; couponOrders: CouponOrder[] };
}
type Kind = 'purchases' | 'coupon-orders';

/** Transfers that wait for a person: approve once the money is in the bank, or reject with why. */
export function Transfers({ onChange }: { onChange: () => void }) {
  const state = useLoad<ToCheck>('/checkout/transfers');
  const [rejecting, setRejecting] = useState<string | null>(null);
  const act = useAction();
  const { reload } = state;
  // A client may be standing at the door: new ones show by themselves.
  useEffect(() => everyWhileInFront(15_000, () => void reload()), [reload]);

  const review = async (kind: Kind, id: string, decision: string, body?: object) => {
    const ok = await act.run(async () => {
      await api.post(`/checkout/${kind}/${id}/review`, { decision, ...body });
      return true;
    });
    if (ok) {
      good();
      setRejecting(null);
    }
    // Refused, e.g. approved on another phone meanwhile: the list says so.
    await reload();
    onChange();
  };
  const approve = async (kind: Kind, id: string, amount: number) => {
    if (await prove(`${t('Money arrived · Approve')} · ${won(amount)}`))
      await review(kind, id, 'approve');
  };
  const decide = (kind: Kind, id: string, amount: number): ReactNode =>
    rejecting === id ? (
      <Why
        placeholder={t('Why? e.g. No transfer arrived')}
        ok={t('Reject')}
        danger
        busy={act.busy}
        onOk={(reason) => void review(kind, id, 'reject', { reason })}
        onBack={() => setRejecting(null)}
        testID="reject-reason"
      />
    ) : (
      <View style={{ gap: 10 }}>
        <Btn
          label={t('Money arrived · Approve')}
          busy={act.busy}
          onPress={() => void approve(kind, id, amount)}
          testID="approve-transfer"
        />
        <Btn
          kind="ghost"
          label={t('Reject')}
          disabled={act.busy}
          onPress={() => setRejecting(id)}
          testID="reject-transfer"
        />
      </View>
    );

  return (
    <Loaded
      state={state}
      isEmpty={(d) =>
        !d.purchases.length &&
        !d.couponOrders.length &&
        !d.notChecked.purchases.length &&
        !d.notChecked.couponOrders.length
      }
      empty={t('No transfers to check. When a client taps “I have sent it”, it shows here.')}
    >
      {(d) => (
        <>
          <ErrorNote error={act.error} />
          {d.purchases.length || d.couponOrders.length ? (
            <Muted>
              {t('Open your bank app. Approve only when the amount has arrived from this name.')}
            </Muted>
          ) : null}
          {d.purchases.map((p) => (
            <Card key={p.id} testID="transfer-row">
              <PayHead
                client={p.client}
                sub={t('Purchase {no} · {n} items · sent {time}', {
                  no: p.receiptNo,
                  n: p.itemCount,
                  time: when(p.sentAt),
                })}
                amount={p.transferAmount}
              />
              {p.couponAmount ? (
                <Muted>
                  {t('Total {total}; {coupon} paid with coupon.', {
                    total: won(p.total),
                    coupon: won(p.couponAmount),
                  })}
                </Muted>
              ) : null}
              <Sender name={p.senderName} />
              <Flags
                sms={p.smsReceived}
                nameDiffers={p.nameMismatch}
                amountDiffers={p.amountDiffers}
                paid={p.smsDepositAmount}
                total={p.transferAmount}
              />
              <ProofView proof={p.proof} />
              <Lines lines={p.lines} />
              {decide('purchases', p.id, p.transferAmount)}
            </Card>
          ))}
          {d.couponOrders.map((o) => (
            <Card key={o.id} testID="coupon-transfer-row">
              <PayHead
                client={o.client}
                sub={t('Coupon {value} · sent {time}', {
                  value: won(o.value),
                  time: when(o.sentAt),
                })}
                amount={o.price}
              />
              <Sender name={o.senderName} />
              <Flags
                sms={o.smsReceived}
                nameDiffers={o.nameMismatch}
                amountDiffers={o.amountDiffers}
                paid={o.smsDepositAmount}
                total={o.price}
              />
              <ProofView proof={o.proof} />
              {decide('coupon-orders', o.id, o.price)}
            </Card>
          ))}
          <NotChecked
            list={d.notChecked}
            busy={act.busy}
            onFound={(kind, id) => void review(kind, id, 'checked')}
          />
        </>
      )}
    </Loaded>
  );
}

/** Approved by a bank message, and still to be found in the bank app by a person. */
function NotChecked({
  list,
  busy,
  onFound,
}: {
  list: ToCheck['notChecked'];
  busy: boolean;
  onFound: (kind: Kind, id: string) => void;
}) {
  const rows = [
    ...list.purchases.map((p) => ({
      ...p,
      kind: 'purchases' as const,
      amount: p.transferAmount,
      at: p.paidAt,
    })),
    ...list.couponOrders.map((o) => ({
      ...o,
      kind: 'coupon-orders' as const,
      amount: o.price,
      at: o.sentAt,
    })),
  ];
  if (!rows.length) return null;
  return (
    <>
      <View>
        <H2>{t('Approved automatically · not checked yet')}</H2>
        <Muted>{t('Look for each in your bank app, then tick it off.')}</Muted>
      </View>
      {rows.map((x) => (
        <Card key={x.id} testID="not-checked-row">
          <Row between>
            <View style={{ flex: 1 }}>
              <Txt w={700}>{x.client?.name}</Txt>
              <Muted>
                {when(x.at)} · {won(x.amount)}
              </Muted>
            </View>
            <Btn
              small
              kind="ghost"
              label={t('Found it')}
              disabled={busy}
              onPress={() => onFound(x.kind, x.id)}
              testID="found-it"
            />
          </Row>
          <Flags
            nameDiffers={x.nameMismatch}
            amountDiffers={x.amountDiffers}
            paid={x.smsDepositAmount}
            total={x.amount}
          />
        </Card>
      ))}
    </>
  );
}
