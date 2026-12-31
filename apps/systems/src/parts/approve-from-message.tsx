import { useEffect, useState } from 'react';
import { api, good, prove, t, useAction, won } from '@manorg/app-native';
import { seoulDate } from '../lib/days';
import { confirmPayment } from '../lib/payments';
import type { Answer } from '../lib/push-answers';
import type { CouponOrder, Notice, Payment, Purchase } from '../shared';
import { Flags } from './checkout/bits';
import { ConfirmSheet } from './confirm-sheet';

type Approve = Extract<Answer, { kind: 'approve' }>;
export interface Asked {
  notice: Notice;
  answer: Approve;
  org: string;
}
interface Found {
  who: string;
  amount: number | null;
  flags?: Omit<Parameters<typeof Flags>[0], 'total'>;
  approve: () => Promise<unknown>;
}

/** What is waiting now, read fresh: null when somebody already decided it. */
async function find({ notice, answer, org }: Asked): Promise<Found | null> {
  const { what, id } = answer;
  if (what === 'person')
    return {
      who: String(notice.payload.name ?? '') || t('Someone applied to join.'),
      amount: null,
      approve: () => api.post(`/applications/${id}/approve`, undefined, { org }),
    };
  if (what === 'payment') {
    const r = await api.get<{ items: Payment[] }>('/payments', { org });
    const p = r.items.find((x) => x.id === id && x.status === 'pending');
    return p?.contractor
      ? {
          who: p.contractor.name,
          amount: p.submittedAmount,
          approve: () => confirmPayment(p, p.submittedAmount, seoulDate(), org),
        }
      : null;
  }
  const r = await api.get<{ purchases: Purchase[]; couponOrders: CouponOrder[] }>(
    '/checkout/transfers',
    { org },
  );
  const row =
    what === 'purchases'
      ? r.purchases.find((x) => x.id === id)
      : r.couponOrders.find((x) => x.id === id);
  if (!row) return null;
  return {
    who: row.senderName || row.client?.name || '',
    amount: 'price' in row ? row.price : row.transferAmount,
    flags: {
      sms: row.smsReceived,
      nameDiffers: row.nameMismatch,
      amountDiffers: row.amountDiffers,
      paid: row.smsDepositAmount,
    },
    approve: () => api.post(`/checkout/${what}/${id}/review`, { decision: 'approve' }, { org }),
  };
}

/**
 * "Approve" under a message on the phone: shows from whom and how much, then asks for the face or
 * finger when it is money. `onEnd` opens the page it is about, answered or not.
 */
export function ApproveFromMessage({ asked, onEnd }: { asked: Asked; onEnd: () => void }) {
  const [found, setFound] = useState<Found | null>(null);
  const act = useAction();
  useEffect(() => {
    let here = true;
    find(asked)
      .then((f) => here && (f ? setFound(f) : onEnd()))
      .catch(() => here && onEnd());
    return () => void (here = false);
    // Read once for one message.
  }, [asked]);
  if (!found) return null;
  const { who, amount, flags } = found;
  const approve = async () => {
    if (amount !== null && !(await prove(`${t('Approve')} · ${won(amount)}`))) return;
    const ok = await act.run(async () => {
      await found.approve();
      return true;
    });
    if (!ok) return;
    good();
    onEnd();
  };
  return (
    <ConfirmSheet
      open
      title={amount === null ? t('Someone applied to join.') : won(amount)}
      text={who}
      detail={
        amount === null
          ? undefined
          : t('Open your bank app. Approve only when the amount has arrived from this name.')
      }
      ok={t('Approve')}
      no={t('Look at it first')}
      busy={act.busy}
      error={act.error}
      onConfirm={() => void approve()}
      onCancel={onEnd}
    >
      {flags && amount !== null ? <Flags {...flags} total={amount} /> : null}
    </ConfirmSheet>
  );
}
