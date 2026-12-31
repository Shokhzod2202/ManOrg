import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import {
  Btn,
  C,
  Card,
  ErrorNote,
  H2,
  Icon,
  List,
  ListRow,
  Loaded,
  Muted,
  Notice,
  Page,
  t,
  Txt,
  useLoad,
  useLoadAll,
  won,
} from '@manorg/app-native';
import { useAgain } from '../lib/again';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';
import type { Supplier } from '../lib/suppliers';
import { PleaseConfirm } from '../parts/money/lists';
import { PaymentRow, Review, SendPayment, Withdraw } from '../parts/money/payments';
import { type Balance, type Party, type Payment, toConfirm } from '../shared';
import type { PageProps } from './props';

type Sums = Pick<Balance, 'outstanding' | 'pendingPayments'>;
interface Summary {
  contractors: ({ contractor: Party } & Sums)[];
  totals: Sums;
}

/** Payments and balances: a store with its suppliers, a distributor with its stores. */
export function Payments({ bottom }: PageProps) {
  const seller = useOrg().organization.type === 'distributor';
  const go = useOpen();
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const suppliers = useLoad<{ items: Supplier[] }>(seller ? null : '/market/suppliers');
  const mine = suppliers.data?.items.filter((s) => s.status === 'approved') ?? null;
  // A store asks per supplier; a distributor gets all its stores at once.
  const sums = useLoadAll<Summary>(
    seller
      ? ['/finance/summary']
      : mine && mine.map((s) => `/finance/summary?provider_id=${s.organization.id}`),
  );
  const payments = useLoad<{ items: Payment[] }>('/payments');
  const balances: Balance[] | null = !sums.data
    ? null
    : seller
      ? sums.data[0]!.contractors.map((r) => ({
          id: r.contractor.id,
          name: r.contractor.name,
          outstanding: r.outstanding,
          pendingPayments: r.pendingPayments,
        }))
      : mine!.map((s, n) => ({
          id: s.organization.id,
          name: s.organization.name,
          outstanding: sums.data![n]?.totals.outstanding ?? 0,
          pendingPayments: sums.data![n]?.totals.pendingPayments ?? 0,
        }));
  const reload = async () => {
    await Promise.all([suppliers.reload(), sums.reload(), payments.reload()]);
  };
  useAgain(reload);

  const all = payments.data?.items ?? [];
  const confirm = seller ? [] : all.filter(toConfirm);
  const pending = all.filter((p) => p.status === 'pending' && !toConfirm(p));
  const toCheck = seller ? pending.filter((p) => p.origin !== 'provider') : [];
  const past = all.filter((p) => !toCheck.includes(p) && !confirm.includes(p));
  const waiting = confirm.length
    ? confirm.length === 1
      ? t('{n} payment for you to confirm', { n: 1 })
      : t('{n} payments for you to confirm', { n: confirm.length })
    : !pending.length
      ? t('No payments waiting')
      : seller
        ? pending.length === 1
          ? t('{n} payment to check', { n: 1 })
          : t('{n} payments to check', { n: pending.length })
        : pending.length === 1
          ? t('{n} payment waiting for the supplier', { n: 1 })
          : t('{n} payments waiting for the supplier', { n: pending.length });
  return (
    <Page
      bottom={bottom}
      testID="payments-page"
      refresh={<RefreshControl refreshing={false} onRefresh={() => void reload()} />}
    >
      <Card testID="total">
        <Muted>{seller ? t('Stores owe you') : t('You owe in total')}</Muted>
        <Txt size={28} w={800}>
          {balances ? won(balances.reduce((n, b) => n + b.outstanding, 0)) : '…'}
        </Txt>
        <Muted>{waiting}</Muted>
      </Card>
      {said ? <Notice kind="ok">{said}</Notice> : null}
      {seller ? (
        <List>
          <ListRow first onPress={() => go('/app/payments/requests')} testID="pr-open">
            <Icon name="bell" color={C.main} />
            <View style={{ flex: 1 }}>
              <Txt w={700}>{t('Ask stores to pay')}</Txt>
              <Muted>
                {t('Requests after each delivery and reminders, sent to store admins.')}
              </Muted>
            </View>
            <Icon name="right" size={18} color={C.muted} />
          </ListRow>
        </List>
      ) : null}
      <PleaseConfirm
        payments={confirm}
        text={t(
          'Your suppliers recorded these payments from you. They do not lower what you owe until you confirm them.',
        )}
        onDone={(m) => {
          setSaid(m);
          void reload();
        }}
      />
      {seller ? null : (
        <>
          <Btn
            label={t('Send a payment')}
            icon="wallet"
            disabled={!balances?.length}
            onPress={() => setSending(true)}
            testID="send-payment-open"
          />
          <SendPayment
            open={sending}
            suppliers={balances ?? []}
            onClose={() => setSending(false)}
            onDone={({ name }) => {
              setSending(false);
              setSaid(t('Sent. It counts once {name} confirms it.', { name }));
              void reload();
            }}
          />
        </>
      )}
      {toCheck.length ? (
        <>
          <H2>{t('To check')}</H2>
          <List testID="to-check">
            {toCheck.map((p, n) => (
              <PaymentRow key={p.id} p={p} seller first={n === 0}>
                <Review p={p} onDone={() => void reload()} />
              </PaymentRow>
            ))}
          </List>
        </>
      ) : null}
      <H2>{seller ? t('Stores') : t('Suppliers')}</H2>
      <ErrorNote error={suppliers.error} />
      <Loaded
        state={{ ...sums, data: balances, loading: sums.loading || suppliers.loading }}
        isEmpty={(d) => !d.length}
        empty={
          seller ? t('No stores buy from you yet.') : t('No suppliers yet. Find one in Suppliers.')
        }
      >
        {(d) => (
          <List testID="balances">
            {d.map((b, n) => (
              <ListRow
                key={b.id}
                first={n === 0}
                testID="balance"
                onPress={() =>
                  go(seller ? `/app/customers/${b.id}` : `/app/distributors/${b.id}?tab=money`)
                }
              >
                <Icon name={seller ? 'store' : 'truck'} color={C.main} />
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{b.name}</Txt>
                  <Muted>
                    {b.pendingPayments
                      ? t('{pendingPayments} waiting for confirmation', {
                          pendingPayments: won(b.pendingPayments),
                        })
                      : b.outstanding
                        ? t('Owed for delivered goods')
                        : t('Settled')}
                  </Muted>
                </View>
                <Txt w={800}>{won(b.outstanding)}</Txt>
                <Icon name="right" size={18} color={C.muted} />
              </ListRow>
            ))}
          </List>
        )}
      </Loaded>
      <H2>{t('History')}</H2>
      <Loaded state={payments} isEmpty={() => !past.length} empty={t('No payments yet.')}>
        {() => (
          <List testID="payment-history">
            {past.map((p, n) => (
              <PaymentRow key={p.id} p={p} seller={seller} first={n === 0}>
                {!seller && p.status === 'pending' ? (
                  <Withdraw p={p} onDone={() => void reload()} />
                ) : null}
              </PaymentRow>
            ))}
          </List>
        )}
      </Loaded>
    </Page>
  );
}
