import { useState } from 'react';
import { Btn, Choice, H2, List, Loaded, Notice, t, useLoad } from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import type { Supplier } from '../../lib/suppliers';
import {
  type Payment,
  type Period,
  type PeriodChoice,
  periodDates,
  toConfirm,
  type Totals,
} from '../../shared';
import {
  DeliveryValues,
  MoneyHistory,
  PeriodCards,
  PeriodPicker,
  PleaseConfirm,
  SettlementList,
} from './lists';
import { PaymentRow, SendPayment, Withdraw } from './payments';

/**
 * What the store owes this supplier: payments to confirm, what was delivered next to what was
 * paid, each delivery's value and what is left, the settlement periods, and the store's payments.
 */
export function SupplierMoney({ s }: { s: Supplier }) {
  const { id, name } = s.organization;
  const [chosen, setChosen] = useState<PeriodChoice | null>(null);
  const [view, setView] = useState<'deliveries' | 'history'>('deliveries');
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const periods = useLoad<{ items: Period[] }>(`/settlement-schedules?provider_id=${id}`);
  const dates = periodDates(periods.data?.items ?? null, chosen);
  const { from, to } = dates.range;
  const totals = useLoad<{ totals: Totals }>(
    `/finance/summary?provider_id=${id}&from=${from}&to=${to}`,
  );
  const payments = useLoad<{ items: Payment[] }>(`/payments?provider_id=${id}`);
  const mine = (payments.data?.items ?? []).filter((p) => p.provider?.id === id);
  const sent = mine.filter((p) => !toConfirm(p));
  const reload = () => {
    void totals.reload();
    void payments.reload();
    void periods.reload();
    setRound((n) => n + 1);
  };
  useAgain(payments.reload);
  const lists = { providerId: id, range: dates.range };
  return (
    <>
      {said ? <Notice kind="ok">{said}</Notice> : null}
      <PleaseConfirm
        payments={mine}
        text={t(
          '{name} recorded these payments from you. They do not lower what you owe until you confirm them.',
          { name },
        )}
        onDone={(m) => {
          setSaid(m);
          reload();
        }}
      />
      <PeriodPicker
        value={dates.choice}
        options={dates.options}
        range={dates.range}
        onChange={setChosen}
      />
      <Loaded state={totals}>{(d) => <PeriodCards totals={d.totals} />}</Loaded>
      <Btn
        label={t('Send a payment')}
        icon="wallet"
        disabled={!totals.data}
        onPress={() => setSending(true)}
        testID="send-payment-open"
      />
      {totals.data ? (
        <SendPayment
          open={sending}
          suppliers={[
            {
              id,
              name,
              outstanding: totals.data.totals.outstanding,
              pendingPayments: totals.data.totals.pendingPayments,
            },
          ]}
          onClose={() => setSending(false)}
          onDone={() => {
            setSending(false);
            setSaid(t('Sent. It counts once {name} confirms it.', { name }));
            reload();
          }}
        />
      ) : null}
      <Choice
        label={t('Deliveries or history')}
        value={view}
        onChange={setView}
        options={[
          { id: 'deliveries', label: t('Deliveries') },
          { id: 'history', label: t('History') },
        ]}
      />
      {view === 'deliveries' ? (
        <DeliveryValues key={round} {...lists} />
      ) : (
        <MoneyHistory key={round} {...lists} />
      )}
      <H2>{t('Settlement periods')}</H2>
      <Loaded state={periods}>{(d) => <SettlementList periods={d.items} />}</Loaded>
      <H2>{t('Payments')}</H2>
      <Loaded state={payments} isEmpty={() => !sent.length} empty={t('No payments to them yet.')}>
        {() => (
          <List>
            {sent.map((p, n) => (
              <PaymentRow key={p.id} p={p} seller={false} first={n === 0}>
                {p.status === 'pending' ? <Withdraw p={p} onDone={reload} /> : null}
              </PaymentRow>
            ))}
          </List>
        )}
      </Loaded>
    </>
  );
}
