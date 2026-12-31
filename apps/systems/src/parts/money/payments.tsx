import { type ReactNode, useState } from 'react';
import { Linking, View } from 'react-native';
import {
  addProof,
  api,
  ApiError,
  Btn,
  C,
  ErrorNote,
  Field,
  good,
  H2,
  LinkBtn,
  Muted,
  Pill,
  type Proof,
  ProofPicker,
  prove,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  won,
} from '@manorg/app-native';
import { recentDay, seoulDate } from '../../lib/days';
import { type Balance, type Payment, payStatus, splitPayment, type Unpaid } from '../../shared';
import { ConfirmSheet } from '../confirm-sheet';
import { DateField } from '../date-field';
import { PickField, PickSheet } from '../pick-item';
import { Viewer } from '../pictures';

/** One payment: from or to whom, how much, and where it stands; what can be done goes under it. */
export function PaymentRow({
  p,
  seller,
  first,
  children,
}: {
  p: Payment;
  seller: boolean;
  first?: boolean;
  children?: ReactNode;
}) {
  const [viewing, setViewing] = useState(false);
  const [label, tone] = payStatus(p, seller);
  const url = p.proofUrl;
  return (
    <View
      testID="payment"
      style={{
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: C.line,
      }}
    >
      <Row between style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt w={700}>{(seller ? p.contractor : p.provider)?.name}</Txt>
          <Muted>
            {recentDay(p.paymentDate ?? p.createdAt)}
            {p.origin === 'provider' && !seller ? ` · ${t('logged by the supplier')}` : ''}
            {p.note ? ` · ${p.note}` : ''}
          </Muted>
          {p.rejectionReason ? (
            <Txt size={13}>
              {t('Reason: {rejectionReason}', { rejectionReason: p.rejectionReason })}
            </Txt>
          ) : null}
          {p.reversedReason ? (
            <Txt size={13}>{t('Reversed: {reason}', { reason: p.reversedReason })}</Txt>
          ) : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4, maxWidth: '46%' }}>
          <Txt w={800}>{won(p.approvedAmount ?? p.submittedAmount)}</Txt>
          <Pill end kind={tone} label={t(label)} />
          {url ? (
            <LinkBtn
              label={t('Proof')}
              // A PDF opens in the phone's own reader; a picture opens here.
              onPress={() =>
                /\.pdf(\?|$)/i.test(url) ? void Linking.openURL(url) : setViewing(true)
              }
            />
          ) : null}
        </View>
      </Row>
      {children}
      {viewing && url ? (
        <Viewer urls={[url]} name={t('Proof')} onClose={() => setViewing(false)} />
      ) : null}
    </View>
  );
}

/** How a payment is split over deliveries: "3 Dec ₩10,000 · 4 Dec ₩5,000". */
const splitText = (p: Payment): string =>
  (p.allocations ?? [])
    .map((a) => `${a.deliveryDate ? recentDay(a.deliveryDate) : '—'} ${won(a.amount)}`)
    .join(' · ');

/**
 * The supplier logged a payment from this store. It counts once the store confirms it; if it is
 * not right the store says why.
 */
export function ConfirmLogged({ p, onDone }: { p: Payment; onDone: (said: string) => void }) {
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState('');
  const act = useAction();
  const amount = won(p.submittedAmount);
  const confirm = async () => {
    if (!(await prove(t('Confirm {amount}', { amount })))) return;
    await act.run(async () => {
      await api.post(`/payments/${p.id}/confirm`, {});
      good();
      onDone(t('Confirmed. Your balance is updated.'));
    });
  };
  const dispute = () =>
    act.run(async () => {
      await api.post(`/payments/${p.id}/dispute`, { reason: reason.trim() });
      good();
      setDisputing(false);
      onDone(t('Sent back to {name} with your reason.', { name: p.provider?.name ?? '' }));
    });
  return (
    <View style={{ gap: 8 }} testID="confirm-logged">
      {splitText(p) ? <Muted>{t('For deliveries: {split}', { split: splitText(p) })}</Muted> : null}
      {disputing ? null : <ErrorNote error={act.error} />}
      <Btn
        label={t('Confirm {amount}', { amount })}
        busy={act.busy && !disputing}
        onPress={() => void confirm()}
        testID="payment-confirm"
      />
      <Btn
        kind="ghost"
        label={t('Not right')}
        disabled={act.busy}
        onPress={() => setDisputing(true)}
        testID="payment-dispute"
      />
      <Sheet open={disputing} onClose={() => !act.busy && setDisputing(false)}>
        <Field
          label={t('What is wrong with it?')}
          value={reason}
          onChangeText={setReason}
          maxLength={500}
          multiline
          placeholder={t('e.g. we paid ₩50,000, not ₩60,000')}
          testID="dispute-why"
        />
        <ErrorNote error={act.error} />
        <Btn
          label={t('Send back')}
          busy={act.busy}
          disabled={!reason.trim()}
          onPress={() => void dispute()}
          testID="dispute-send"
        />
        <Btn kind="ghost" label={t('Cancel')} onPress={() => setDisputing(false)} />
      </Sheet>
    </View>
  );
}

/** The store takes back a payment it sent, while the supplier has not checked it. */
export function Withdraw({ p, onDone }: { p: Payment; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const act = useAction();
  return (
    <>
      <Btn
        small
        kind="ghost"
        label={t('Withdraw')}
        onPress={() => setAsking(true)}
        testID="payment-withdraw"
      />
      <ConfirmSheet
        open={asking}
        danger
        title={t('Withdraw')}
        text={t('Withdraw this payment of {amount}?', { amount: won(p.submittedAmount) })}
        ok={t('Withdraw')}
        busy={act.busy}
        error={act.error}
        onCancel={() => setAsking(false)}
        onConfirm={() =>
          void act.run(async () => {
            await api.post(`/payments/${p.id}/cancel`);
            setAsking(false);
            onDone();
          })
        }
      />
    </>
  );
}

/** A store tells one supplier it paid, with the transfer's screenshot or receipt. */
export function SendPayment({
  open,
  suppliers,
  onDone,
  onClose,
}: {
  open: boolean;
  suppliers: Balance[];
  onDone: (to: Balance) => void;
  onClose: () => void;
}) {
  const [to, setTo] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [proof, setProof] = useState<Proof | null>(null);
  const act = useAction();
  const supplier = suppliers.find((s) => s.id === to) ?? suppliers[0];
  const named = (s: Balance) =>
    t('{name} (you owe {outstanding})', { name: s.name, outstanding: won(s.outstanding) });
  const send = () =>
    act.run(async () => {
      const form = new FormData();
      form.append('providerId', supplier!.id);
      form.append('amount', amount);
      if (note.trim()) form.append('note', note.trim());
      await api.post('/payments', addProof(form, proof!));
      good();
      setAmount('');
      setNote('');
      setProof(null);
      onDone(supplier!);
    });
  return (
    <Sheet
      open={open}
      onClose={() => !act.busy && onClose()}
      testID="send-payment"
      foot={
        <>
          <ErrorNote error={act.error} />
          <Btn
            label={act.busy ? t('Sending…') : t('Send payment')}
            busy={act.busy}
            disabled={!supplier || !(Number(amount) > 0) || !proof}
            onPress={() => void send()}
            testID="payment-send"
          />
        </>
      }
    >
      <H2>{t('Send a payment')}</H2>
      {suppliers.length > 1 ? (
        <PickField
          label={t('Supplier')}
          value={supplier ? named(supplier) : ''}
          onPress={() => setPicking(true)}
        />
      ) : supplier ? (
        <Muted>{named(supplier)}</Muted>
      ) : null}
      <Field
        label={t('Amount (₩)')}
        value={amount}
        onChangeText={(v) => setAmount(v.replace(/\D/g, '').slice(0, 10))}
        keyboardType="number-pad"
        error={act.fields.amount?.[0]}
        testID="payment-amount"
      />
      <Field
        label={t('Note (optional)')}
        value={note}
        onChangeText={setNote}
        maxLength={500}
        placeholder={t('e.g. bank transfer')}
      />
      <ProofPicker
        value={proof}
        onChange={setProof}
        disabled={act.busy}
        hint={t('Your balance changes once the supplier confirms they received it.')}
      />
      <PickSheet
        open={picking}
        title={t('Supplier')}
        items={suppliers.map((s) => ({ id: s.id, name: named(s) }))}
        chosen={supplier?.id}
        onClose={() => setPicking(false)}
        onPick={(x) => {
          setTo(x.id);
          setPicking(false);
        }}
      />
    </Sheet>
  );
}

/**
 * A distributor checks a payment. Confirming splits it over the store's unpaid deliveries, oldest
 * first; the server checks the split again.
 */
export function Review({ p, onDone }: { p: Payment; onDone: () => void }) {
  const [open, setOpen] = useState<'confirm' | 'reject' | null>(null);
  const [amount, setAmount] = useState(String(p.submittedAmount));
  const [date, setDate] = useState(seoulDate());
  const [reason, setReason] = useState('');
  const act = useAction();
  const approve = async () => {
    if (!(await prove(t('Confirm {amount}', { amount: won(Number(amount)) })))) return;
    await act.run(async () => {
      const owed = await api.get<{ items: Unpaid[] }>(
        `/finance/deliveries?contractor_id=${p.contractor!.id}&from=${seoulDate(-339)}&to=${seoulDate(60)}`,
      );
      const { allocations, left } = splitPayment(Number(amount), owed.items);
      if (left > 0)
        throw new ApiError(
          400,
          'OVER_BALANCE',
          t('This is {left} more than the store owes for delivered goods. Lower the amount.', {
            left: won(left),
          }),
        );
      await api.post(`/payments/${p.id}/approve`, {
        approvedAmount: Number(amount),
        paymentDate: date,
        allocations,
      });
      good();
      setOpen(null);
      onDone();
    });
  };
  const reject = () =>
    act.run(async () => {
      await api.post(`/payments/${p.id}/reject`, { reason: reason.trim() });
      setOpen(null);
      onDone();
    });
  return (
    <>
      <Btn label={t('Check payment')} onPress={() => setOpen('confirm')} testID="payment-check" />
      <Sheet open={open !== null} onClose={() => !act.busy && setOpen(null)} testID="review">
        <H2>
          {p.contractor?.name} · {won(p.submittedAmount)}
        </H2>
        {open === 'reject' ? (
          <Field
            label={t('Reason for the store')}
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            multiline
            testID="review-why"
          />
        ) : (
          <>
            <Field
              label={t('Amount received (₩)')}
              value={amount}
              onChangeText={(v) => setAmount(v.replace(/\D/g, '').slice(0, 10))}
              keyboardType="number-pad"
              testID="review-amount"
            />
            <DateField label={t('Received on')} value={date} onChange={setDate} />
          </>
        )}
        <ErrorNote error={act.error} />
        {open === 'reject' ? (
          <>
            <Btn
              kind="danger"
              label={t('Reject payment')}
              busy={act.busy}
              disabled={!reason.trim()}
              onPress={() => void reject()}
              testID="review-reject"
            />
            <Btn kind="ghost" label={t('Back')} onPress={() => setOpen('confirm')} />
          </>
        ) : (
          <>
            <Btn
              label={t('Confirm received')}
              busy={act.busy}
              disabled={!(Number(amount) > 0) || !date}
              onPress={() => void approve()}
              testID="review-confirm"
            />
            <Btn
              kind="ghost"
              label={t('Reject')}
              onPress={() => setOpen('reject')}
              testID="review-to-reject"
            />
          </>
        )}
      </Sheet>
    </>
  );
}
