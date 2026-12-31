import { useState } from 'react';
import {
  api,
  Btn,
  Card,
  ErrorNote,
  good,
  Loaded,
  Muted,
  Pill,
  prove,
  Row,
  t,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import { seoulDate } from '../../lib/days';
import { type HistoryItem, STATUS, STATUS_PILL } from '../../shared';
import { DayNav, Flags, PayHead, ProofView, Sender, Sums, Why } from './bits';

/** Every transfer clients sent, day by day; an admin can approve one that was rejected wrongly. */
export function TransferHistory({ admin, onChange }: { admin: boolean; onChange: () => void }) {
  const [day, setDay] = useState(seoulDate);
  const [open, setOpen] = useState<string | null>(null);
  const act = useAction();
  const state = useLoad<{
    items: HistoryItem[];
    summary: { waiting: number; approved: number; rejected: number; approvedAmount: number };
  }>(`/checkout/transfers/history?day=${day}`);
  const reapprove = async (i: HistoryItem, reason: string) => {
    if (!(await prove(`${t('Approve now')} · ${won(i.amount)}`))) return;
    const ok = await act.run(async () => {
      const kind = i.kind === 'purchase' ? 'purchases' : 'coupon-orders';
      await api.post(`/checkout/${kind}/${i.id}/reapprove`, { reason });
      return true;
    });
    if (!ok) return;
    good();
    setOpen(null);
    await state.reload();
    onChange();
  };
  return (
    <>
      <DayNav day={day} onDay={setDay} />
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No transfers were sent on this day.')}
      >
        {(d) => (
          <>
            <Sums
              items={[
                [String(d.summary.approved), t('Approved')],
                [String(d.summary.rejected), t('Rejected')],
                [String(d.summary.waiting), t('Waiting')],
                [won(d.summary.approvedAmount), t('Received')],
              ]}
            />
            {d.items.map((i) => (
              <Card key={i.id} testID="history-row">
                <PayHead
                  client={i.client}
                  sub={`${
                    i.kind === 'purchase'
                      ? t('Purchase {no}', { no: i.receiptNo })
                      : t('Coupon {value}', { value: won(i.total) })
                  } · ${t('sent {time}', { time: when(i.sentAt) })}`}
                  amount={i.amount}
                />
                <Row wrap gap={6}>
                  <Pill kind={STATUS_PILL[i.status]} label={t(STATUS[i.status] ?? i.status)} />
                  {i.autoApproved ? (
                    <Pill
                      label={
                        i.transferCheckedAt
                          ? t('Automatic · checked')
                          : t('Automatic · not checked')
                      }
                    />
                  ) : null}
                </Row>
                {i.reviewedBy || i.rejectReason ? (
                  <Muted>
                    {[
                      i.reviewedBy
                        ? t('{name} decided at {time}', {
                            name: i.reviewedBy,
                            time: when(i.reviewedAt),
                          })
                        : null,
                      i.rejectReason ? `“${i.rejectReason}”` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Muted>
                ) : null}
                <Sender name={i.senderName} />
                <Flags
                  nameDiffers={i.nameMismatch}
                  amountDiffers={i.amountDiffers}
                  paid={i.smsDepositAmount}
                  total={i.amount}
                />
                <ProofView proof={i.proof} />
                {admin && i.status === 'rejected' ? (
                  open === i.id ? (
                    <>
                      <Why
                        placeholder={t('Why? e.g. Rejected by mistake, the money is in the bank')}
                        ok={t('Approve now')}
                        busy={act.busy}
                        onOk={(reason) => void reapprove(i, reason)}
                        onBack={() => setOpen(null)}
                        testID="reapprove-reason"
                      />
                      <ErrorNote error={act.error} />
                    </>
                  ) : (
                    <Btn
                      kind="ghost"
                      label={t('Approve after all')}
                      onPress={() => setOpen(i.id)}
                      testID="reapprove"
                    />
                  )
                ) : null}
              </Card>
            ))}
          </>
        )}
      </Loaded>
    </>
  );
}
