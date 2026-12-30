import { useState } from 'react';
import {
  api,
  Btn,
  Card,
  ErrorNote,
  good,
  Loaded,
  Muted,
  Notice,
  prove,
  Row,
  t,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import { REFUND_FILTERS, type RefundRequest } from '../../shared';
import { Chips } from '../chips';
import { ConfirmSheet } from '../confirm-sheet';
import { PayHead, Told, Why } from './bits';

type Status = (typeof REFUND_FILTERS)[number]['id'];

/** What clients asked to have back: approve, or decline with a reason the client reads. */
export function Refunds({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState<Status>('pending');
  const [declining, setDeclining] = useState<string | null>(null);
  const [paying, setPaying] = useState<RefundRequest | null>(null);
  const act = useAction();
  const state = useLoad<{ requests: RefundRequest[] }>(
    `/checkout/refund-requests?status=${status}`,
  );
  const decide = async (r: RefundRequest, body: object) => {
    const ok = await act.run(async () => {
      await api.post(`/checkout/refund-requests/${r.id}/decide`, body);
      return true;
    });
    if (!ok) return;
    good();
    setDeclining(null);
    setPaying(null);
    await state.reload();
    onChange();
  };
  const approve = async (r: RefundRequest) => {
    if (await prove(`${t('Refund')} · ${won(r.purchase.total)}`))
      await decide(r, { decision: 'approve' });
  };
  return (
    <>
      <Chips
        slide
        items={REFUND_FILTERS.map((f) => ({ id: f.id, label: t(f.label) }))}
        on={[status]}
        onPress={(id) => setStatus(id as Status)}
      />
      {paying ? null : <ErrorNote error={act.error} />}
      <Loaded
        state={state}
        isEmpty={(d) => !d.requests.length}
        empty={status === 'pending' ? t('No refund requests are waiting.') : t('Nothing here yet.')}
      >
        {(d) => (
          <>
            {d.requests.map((r) => (
              <Card key={r.id} testID="refund-request">
                <PayHead
                  client={r.purchase.client}
                  sub={`${t('Purchase {no}', { no: r.purchase.receiptNo })} · ${t('asked {time}', { time: when(r.createdAt) })}`}
                  amount={r.purchase.total}
                />
                <Notice>{`“${r.reason}”`}</Notice>
                <Muted>
                  {r.purchase.lines
                    .map((l) => (l.scaleLabel ? l.name : `${l.name} × ${l.quantity}`))
                    .join(', ')}
                </Muted>
                {r.purchase.transferAmount > 0 ? (
                  <Told
                    label={t('Pay back {amount} to', { amount: won(r.purchase.transferAmount) })}
                  >
                    {r.refundAccount ?? '—'}
                  </Told>
                ) : null}
                {r.purchase.couponAmount > 0 ? (
                  <Muted>
                    {t('{amount} goes back to their coupons.', {
                      amount: won(r.purchase.couponAmount),
                    })}
                  </Muted>
                ) : null}
                {r.status !== 'pending' ? (
                  <Muted>
                    {r.decidedBy
                      ? t('{name} decided at {time}', {
                          name: r.decidedBy,
                          time: when(r.decidedAt),
                        })
                      : when(r.decidedAt)}
                    {r.declineReason ? ` · “${r.declineReason}”` : ''}
                  </Muted>
                ) : declining === r.id ? (
                  <Why
                    placeholder={t('Why not? The client sees this.')}
                    ok={t('Decline')}
                    busy={act.busy}
                    onOk={(reason) => void decide(r, { decision: 'decline', reason })}
                    onBack={() => setDeclining(null)}
                    testID="refund-decline-reason"
                  />
                ) : (
                  <Row>
                    <Btn
                      style={{ flex: 1 }}
                      kind="ghost"
                      label={t('Decline')}
                      disabled={act.busy}
                      onPress={() => setDeclining(r.id)}
                      testID="refund-decline"
                    />
                    <Btn
                      style={{ flex: 1 }}
                      label={t('Refund')}
                      disabled={act.busy}
                      onPress={() => {
                        act.setError(null);
                        setPaying(r);
                      }}
                      testID="refund-approve"
                    />
                  </Row>
                )}
              </Card>
            ))}
          </>
        )}
      </Loaded>
      <ConfirmSheet
        open={paying !== null}
        title={t('Refund')}
        text={
          paying && paying.purchase.transferAmount > 0
            ? t('Refund {amount}? Send the money back yourself to: {account}', {
                amount: won(paying.purchase.transferAmount),
                account: paying.refundAccount ?? '',
              })
            : t('Refund this purchase? The coupon amount goes back to the client.')
        }
        ok={t('Refund')}
        danger
        busy={act.busy}
        error={act.error}
        onConfirm={() => paying && void approve(paying)}
        onCancel={() => setPaying(null)}
      />
    </>
  );
}
