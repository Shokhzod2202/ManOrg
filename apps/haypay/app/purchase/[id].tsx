import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { type Basket, type Purchase, STATUS } from '../../src/shared';
import { api } from '../../src/lib/api';
import { everyWhileInFront } from '../../src/lib/awake';
import { good } from '../../src/lib/feedback';
import { grouped, pct, when, won } from '../../src/lib/format';
import { t } from '../../src/lib/i18n';
import { forgetPass, newPass, type SavedPass, savedPass } from '../../src/lib/pass-store';
import { useSession } from '../../src/lib/session';
import { rememberStore } from '../../src/lib/store-choice';
import { useAction, useLoad } from '../../src/lib/use-load';
import { AppBar } from '../../src/parts/app-bar';
import { GuestLocked } from '../../src/parts/guest';
import { PassScreen } from '../../src/parts/pass';
import { CopyRow } from '../../src/parts/pieces';
import { addProof, type Proof, ProofPicker, SenderName } from '../../src/parts/proof';
import { PushOffer } from '../../src/parts/push-card';
import { SeeProof, SmsCheck } from '../../src/parts/sms-check';
import {
  Btn,
  Card,
  ErrorNote,
  Field,
  H2,
  Line,
  Loaded,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  Txt,
} from '../../src/ui/kit';
import { C } from '../../src/ui/theme';

export default function PurchaseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me } = useSession();
  const state = useLoad<{ purchase: Purchase }>(me ? `/client/purchases/${id}` : null);
  const p = state.data?.purchase;
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar back storeId={p?.store.id} />
      <Page bottom={40}>
        {me ? (
          <Loaded state={state}>
            {({ purchase }) => (
              <One
                purchase={purchase}
                reload={state.reload}
                onChange={(np) => state.setData({ purchase: np })}
              />
            )}
          </Loaded>
        ) : (
          <GuestLocked next={`/purchase/${id}`} />
        )}
      </Page>
    </View>
  );
}

/**
 * One purchase: waiting for the transfer it shows the account to copy; sent, it waits for the store;
 * paid, it shows the pass. The receipt is always below.
 */
function One({
  purchase: p,
  reload,
  onChange,
}: {
  purchase: Purchase;
  reload: () => Promise<void>;
  onChange: (p: Purchase) => void;
}) {
  const router = useRouter();
  const act = useAction();
  const { me, reloadMe } = useSession();
  const [pass, setPass] = useState<SavedPass | null>(null);
  const [proof, setProof] = useState<Proof | null>(null);
  const remembered = me?.bankHolderName ?? '';
  const [sender, setSender] = useState(remembered);
  const path = `/client/purchases/${p.id}`;
  const pending = p.status === 'pending_payment';
  const waitingPass = pending && Boolean(p.manualCheckAt);
  const smsConfirms = Boolean(p.bank?.smsConfirms);

  // Waiting on the store or on the door: look again every few seconds.
  const passOpen = pass !== null;
  const watching = (pending && Boolean(p.sentAt)) || (p.status === 'paid' && passOpen);
  useEffect(
    () => (watching ? everyWhileInFront(passOpen ? 3000 : 5000, () => void reload()) : undefined),
    [watching, passOpen, reload],
  );
  // The pass did its job, or the purchase changed: it closes and is forgotten.
  const over = waitingPass ? Boolean(p.pass?.usedAt) : p.status !== 'paid';
  useEffect(() => {
    if (!over) return;
    forgetPass(p.id);
    setPass(null);
  }, [over, p.id]);
  // Paid: the pass is fetched ahead, so it opens at the door without a signal.
  const paid = p.status === 'paid';
  useEffect(() => {
    if (!paid) return;
    good();
    if (!savedPass(p.id)) void newPass(p.id).catch(() => undefined);
  }, [paid, p.id]);

  const sent = () =>
    act.run(async () => {
      const form = new FormData();
      form.append('senderName', sender.trim());
      if (proof) addProof(form, proof);
      onChange((await api.post<{ purchase: Purchase }>(`${path}/sent`, form)).purchase);
      void reloadMe();
    });
  const cancel = () =>
    act.run(async () =>
      onChange((await api.post<{ purchase: Purchase }>(`${path}/cancel`)).purchase),
    );
  const again = () =>
    act.run(async () => {
      const r = await api.post<{ skipped: number; basket: Basket }>(`${path}/again`);
      rememberStore(r.basket.storeId);
      router.push({ pathname: '/basket', params: { store: r.basket.storeId } });
    });
  const showPass = () =>
    act.run(async () => {
      const saved = savedPass(p.id);
      if (saved) return setPass(saved);
      const made = await newPass(p.id);
      onChange(made.purchase);
      setPass(made);
    });

  return (
    <>
      <Status purchase={p} />
      {pending && !p.sentAt ? (
        <Card testID="transfer">
          <H2>{t('Send {amount} by bank transfer', { amount: won(p.transferAmount) })}</H2>
          {p.bank ? (
            <>
              <CopyRow
                top={p.bank.bankName}
                text={p.bank.accountNumber ?? ''}
                copy={`${p.bank.bankName ?? ''} ${p.bank.accountNumber ?? ''}`.trim()}
                sub={p.bank.accountHolder}
                testID="copy-account"
              />
              <CopyRow
                text={won(p.transferAmount)}
                copy={String(p.transferAmount)}
                testID="copy-amount"
              />
              <Muted>
                {smsConfirms
                  ? t(
                      'Open your bank app, paste the account and the amount and send it. Then type the name your bank shows and tap the button.',
                    )
                  : t(
                      'Open your bank app, paste the account and the amount, send it and take a screenshot. Then add the screenshot here and tap the button.',
                    )}
              </Muted>
            </>
          ) : (
            <Notice kind="error">{t('This store does not take transfers yet. Ask staff.')}</Notice>
          )}
          {p.couponAmount > 0 ? (
            <Muted>{t('{amount} comes from your coupon.', { amount: won(p.couponAmount) })}</Muted>
          ) : null}
          {p.bank ? (
            <SenderName
              value={sender}
              onChange={setSender}
              remembered={remembered}
              disabled={act.busy}
            />
          ) : null}
          {smsConfirms ? (
            <Muted>
              {t(
                'Required: we match this name and the amount with the bank’s message to confirm your payment automatically. Use the name exactly as your bank shows it.',
              )}
            </Muted>
          ) : null}
          {p.bank && !smsConfirms ? (
            <ProofPicker
              value={proof}
              onChange={setProof}
              disabled={act.busy}
              hint={t('The store checks it before your purchase is approved. Required.')}
            />
          ) : null}
          <ErrorNote error={act.error} />
          <Btn
            label={t('I have sent it')}
            busy={act.busy}
            disabled={(!proof && !smsConfirms) || !sender.trim() || !p.bank}
            onPress={() => void sent()}
            testID="sent"
          />
          <Btn
            kind="ghost"
            label={t('Cancel this purchase')}
            disabled={act.busy}
            onPress={() => void cancel()}
            testID="cancel-purchase"
          />
        </Card>
      ) : null}
      {pending && p.sentAt && (smsConfirms || p.manualCheckAt) ? (
        <SmsCheck
          purchase={p}
          onChange={onChange}
          onWaitingPass={() => void showPass()}
          passBusy={act.busy}
        />
      ) : null}
      {pending && p.sentAt && !smsConfirms && !p.manualCheckAt ? (
        <Card testID="waiting" style={{ alignItems: 'center' }}>
          <ActivityIndicator size="large" color={C.green} />
          <Txt w={700} center>
            {t('Waiting for the store to see your transfer')}
          </Txt>
          <Muted center>
            {t('This page updates by itself. Keep your items with you until it says Paid.')}
          </Muted>
          <SeeProof purchase={p} />
        </Card>
      ) : null}
      {pending && p.sentAt ? <PushOffer /> : null}
      {paid ? (
        <Card style={{ alignItems: 'center' }}>
          <Txt size={38}>✅</Txt>
          {p.sentAt && !p.proof && !p.manualCheckAt ? (
            <Txt w={700}>{t('Payment confirmed ✅')}</Txt>
          ) : null}
          <Txt w={700} center>
            {t('Paid. Show your pass at the door.')}
          </Txt>
          <ErrorNote error={act.error} />
          <Btn
            label={t('Show pass')}
            busy={act.busy}
            onPress={() => void showPass()}
            style={{ alignSelf: 'stretch' }}
            testID="show-pass"
          />
        </Card>
      ) : null}
      {p.status === 'rejected' || p.status === 'cancelled' ? (
        <Card>
          <ErrorNote error={act.error} />
          <Btn
            label={t('Put these items in the basket again')}
            busy={act.busy}
            onPress={() => void again()}
            testID="buy-again"
          />
        </Card>
      ) : null}
      {paid || p.status === 'checked' || p.refundRequest ? (
        <Refund purchase={p} onChange={onChange} />
      ) : null}
      <Receipt purchase={p} />
      <PassScreen
        open={passOpen}
        code={pass?.code ?? ''}
        expiresAt={pass?.expiresAt ?? ''}
        purchase={p}
        waiting={waitingPass}
        onClose={() => setPass(null)}
      />
    </>
  );
}

function Status({ purchase: p }: { purchase: Purchase }) {
  const s = STATUS[p.status];
  return (
    <>
      <Row between>
        <Pill kind={s.pill} label={t(s.label)} />
        <Muted>{when(p.orderedAt)}</Muted>
      </Row>
      {p.status === 'rejected' && p.rejectReason ? (
        <Notice kind="error">
          {t('The store did not find your transfer: {reason}', { reason: p.rejectReason })}
        </Notice>
      ) : null}
      {p.status === 'refunded' ? (
        <Notice>
          {t('Refunded {when}: {reason}', {
            when: when(p.refundedAt),
            reason: p.refundReason ?? '',
          })}
        </Notice>
      ) : null}
      {p.status === 'checked' ? (
        <Notice kind="ok">
          {t('Checked at the door {when}. Thank you!', { when: when(p.checkedAt) })}
        </Notice>
      ) : null}
    </>
  );
}

/** Asking the store for the money back; the store decides and sends it by its own transfer. */
function Refund({
  purchase: p,
  onChange,
}: {
  purchase: Purchase;
  onChange: (p: Purchase) => void;
}) {
  const act = useAction();
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [account, setAccount] = useState('');
  const r = p.refundRequest;
  const needsAccount = p.transferAmount > 0;
  const canAsk = (p.status === 'paid' || p.status === 'checked') && r?.status !== 'pending';
  const path = `/client/purchases/${p.id}/refund-request`;
  const send = () =>
    act.run(async () => {
      const res = await api.post<{ purchase: Purchase }>(path, {
        reason: reason.trim(),
        ...(needsAccount ? { refundAccount: account.trim() } : {}),
      });
      onChange(res.purchase);
      setOpen(false);
      setReason('');
    });
  const cancel = () =>
    act.run(async () =>
      onChange((await api.post<{ purchase: Purchase }>(`${path}/cancel`)).purchase),
    );
  if (!r && !open && canAsk)
    return (
      <Btn
        kind="ghost"
        label={t('Ask for a refund')}
        onPress={() => setOpen(true)}
        testID="refund-ask"
      />
    );
  return (
    <Card testID="refund">
      {r?.status === 'pending' ? (
        <>
          <Txt w={700}>{t('Refund asked. Waiting for the store.')}</Txt>
          <Muted>{r.reason}</Muted>
          {r.refundAccount ? (
            <Muted>{t('Back to: {account}', { account: r.refundAccount })}</Muted>
          ) : null}
          <ErrorNote error={act.error} />
          <Btn
            kind="ghost"
            label={t('Cancel the refund request')}
            busy={act.busy}
            onPress={() => void cancel()}
          />
        </>
      ) : null}
      {r?.status === 'declined' ? (
        <Notice kind="error">
          {t('The store said no to your refund: {reason}', { reason: r.declineReason ?? '' })}
        </Notice>
      ) : null}
      {r?.status === 'approved' ? (
        <Notice kind="ok">{t('The store agreed to your refund.')}</Notice>
      ) : null}
      {canAsk && !open ? (
        <Btn kind="ghost" label={t('Ask for a refund')} onPress={() => setOpen(true)} />
      ) : null}
      {canAsk && open ? (
        <>
          <H2>{t('Ask for a refund')}</H2>
          <Field
            label={t('Why?')}
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            multiline
            placeholder={t('For example: the bread was stale')}
            error={act.fields.reason?.[0]}
            testID="refund-reason"
          />
          {needsAccount ? (
            <Field
              label={t('Your bank and account number for the money back')}
              value={account}
              onChangeText={setAccount}
              maxLength={120}
              placeholder={
                me?.bankHolderName
                  ? t('For example: KB 123-45-6789, {name}', { name: me.bankHolderName })
                  : t('For example: KB 123-45-6789')
              }
              error={act.fields.refundAccount?.[0]}
            />
          ) : (
            <Muted>{t('Paid by coupon: it goes back to your coupons.')}</Muted>
          )}
          <ErrorNote error={act.error} />
          <Btn
            label={t('Send the request')}
            busy={act.busy}
            disabled={!reason.trim() || (needsAccount && !account.trim())}
            onPress={() => void send()}
            testID="refund-send"
          />
          <Btn kind="ghost" label={t('Not now')} onPress={() => setOpen(false)} />
        </>
      ) : null}
    </Card>
  );
}

function Receipt({ purchase: p }: { purchase: Purchase }) {
  return (
    <Card testID="receipt">
      <Row between>
        <H2>{t('Receipt')}</H2>
        <Muted selectable>{p.receiptNo}</Muted>
      </Row>
      {p.lines.map((l) => (
        <Line
          key={l.id}
          left={`${l.name}  ${l.scaleLabel ? t('weighed') : `${won(l.unitPrice)} × ${l.quantity}`}`}
          right={won(l.lineTotal)}
        />
      ))}
      <View style={{ height: 1, backgroundColor: C.line }} />
      <Line strong left={t('Total')} right={won(p.total)} testID="receipt-total" />
      {p.couponAmount > 0 ? <Line muted left={t('Coupon')} right={won(p.couponAmount)} /> : null}
      {p.transferDiscount ? (
        <Line
          muted
          left={t('Transfer discount {rate}%', { rate: pct(p.transferDiscountRate ?? 0) })}
          right={`−${won(p.transferDiscount)}`}
        />
      ) : null}
      {p.transferAmount > 0 ? (
        <Line muted left={t('Transfer')} right={won(p.transferAmount)} />
      ) : null}
      {p.points ? <Line left={t('Points earned')} right={`+${grouped(p.points)}`} /> : null}
      {p.paidAt ? <Muted>{t('Paid {when}', { when: when(p.paidAt) })}</Muted> : null}
    </Card>
  );
}
