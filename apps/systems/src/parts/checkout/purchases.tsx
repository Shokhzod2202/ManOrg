import { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  api,
  C,
  Card,
  good,
  Icon,
  Loaded,
  Muted,
  Pill,
  prove,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import { CallClient } from '../../lib/clients';
import { seoulDate } from '../../lib/days';
import { type Purchase, STATUS, STATUS_PILL } from '../../shared';
import { Chips } from '../chips';
import { ConfirmSheet } from '../confirm-sheet';
import { DayNav, Lines, ProofView, Sender, Why } from './bits';

const SHOWN = ['pending_payment', 'paid', 'checked', 'rejected', 'cancelled', 'refunded'];

/** What clients bought on a day. A tap opens the items; an admin can pay one back from there. */
export function Purchases({ admin }: { admin: boolean }) {
  const [day, setDay] = useState(seoulDate);
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const state = useLoad<{ purchases: Purchase[] }>(
    `/checkout/purchases?day=${day}${status ? `&status=${status}` : ''}`,
  );
  return (
    <>
      <DayNav day={day} onDay={setDay} />
      <Chips
        slide
        items={[{ id: '', label: t('All') }, ...SHOWN.map((id) => ({ id, label: t(STATUS[id]!) }))]}
        on={[status]}
        onPress={setStatus}
      />
      <Loaded
        state={state}
        isEmpty={(d) => !d.purchases.length}
        empty={t('No client purchases on this day.')}
      >
        {(d) => (
          <>
            <Muted>
              {t('{n} purchases · {total} paid', {
                n: d.purchases.length,
                total: won(
                  d.purchases
                    .filter((p) => p.status === 'paid' || p.status === 'checked')
                    .reduce((s, p) => s + p.total, 0),
                ),
              })}
            </Muted>
            {d.purchases.map((p) => (
              <Card key={p.id} testID="purchase-row">
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open === p.id }}
                  onPress={() => setOpen(open === p.id ? null : p.id)}
                  style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}
                  testID="purchase-open"
                >
                  <View style={{ flex: 1, gap: 4, alignItems: 'flex-start' }}>
                    <Txt w={700}>{p.client.name}</Txt>
                    <Muted>
                      #{p.receiptNo} · {when(p.orderedAt)}
                    </Muted>
                    <Row wrap gap={6}>
                      <Pill kind={STATUS_PILL[p.status]} label={t(STATUS[p.status] ?? p.status)} />
                      {p.client.staff ? (
                        <Pill kind="warn" label={t('Staff of this store')} />
                      ) : null}
                    </Row>
                  </View>
                  <Txt w={800} size={17}>
                    {won(p.total)}
                  </Txt>
                  <Icon name={open === p.id ? 'up' : 'down'} size={18} color={C.muted} />
                </Pressable>
                {open === p.id ? (
                  <Detail
                    p={p}
                    refundable={admin && (p.status === 'paid' || p.status === 'checked')}
                    onRefunded={() => void state.reload()}
                  />
                ) : null}
              </Card>
            ))}
          </>
        )}
      </Loaded>
    </>
  );
}

function Detail({
  p,
  refundable,
  onRefunded,
}: {
  p: Purchase;
  refundable: boolean;
  onRefunded: () => void;
}) {
  const act = useAction();
  const [reason, setReason] = useState<string | null>(null);
  const refund = async () => {
    if (!(await prove(`${t('Refund')} · ${won(p.total)}`))) return;
    const ok = await act.run(async () => {
      await api.post(`/checkout/purchases/${p.id}/refund`, { reason });
      return true;
    });
    if (!ok) return;
    good();
    setReason(null);
    onRefunded();
  };
  const story = [
    p.couponAmount ? t('Coupon {n}', { n: won(p.couponAmount) }) : null,
    p.transferAmount
      ? `${t('Transfer {n}', { n: won(p.transferAmount) })}${
          p.autoApproved
            ? ` · ${p.transferCheckedAt ? t('approved automatically, checked') : t('approved automatically, not checked')}`
            : p.reviewedBy
              ? ` · ${t('approved by {name}', { name: p.reviewedBy })}`
              : ''
        }`
      : null,
    p.pass?.usedAt
      ? t('Pass checked {time} by {name}', {
          time: when(p.pass.usedAt),
          name: p.pass.usedBy ?? '',
        })
      : null,
    p.rejectReason ? t('Rejected: {r}', { r: p.rejectReason }) : null,
    p.refundReason
      ? t('Refunded {time} by {name}: {r}', {
          time: when(p.refundedAt),
          name: p.refundedBy ?? '',
          r: p.refundReason,
        })
      : null,
  ].filter((x) => x !== null);
  return (
    <>
      <CallClient userId={p.client.userId} />
      {p.transferAmount ? (
        <>
          <Sender name={p.senderName} />
          <ProofView proof={p.proof} />
        </>
      ) : null}
      <Lines lines={p.lines} />
      <View>
        {story.map((x) => (
          <Muted key={x}>{x}</Muted>
        ))}
      </View>
      {refundable ? (
        <Why
          placeholder={t('Reason for the refund')}
          ok={t('Refund')}
          danger
          busy={act.busy}
          onOk={setReason}
          testID="refund-reason"
        />
      ) : null}
      <ConfirmSheet
        open={reason !== null}
        title={t('Refund')}
        text={t(
          'Refund this purchase? Stock and coupon money come back. Pay a transfer back yourself.',
        )}
        detail={won(p.total)}
        ok={t('Refund')}
        danger
        busy={act.busy}
        error={act.error}
        onConfirm={() => void refund()}
        onCancel={() => setReason(null)}
      />
    </>
  );
}
