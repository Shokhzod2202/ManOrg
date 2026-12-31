import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  count,
  ErrorNote,
  getLocale,
  good,
  Line,
  List,
  Loaded,
  type LoadState,
  Muted,
  Notice,
  Row,
  t,
  Txt,
  useAction,
  useLoadAll,
  won,
} from '@manorg/app-native';
import { recentDay, seoulDate } from '../../lib/days';
import { runsIt } from '../../lib/menu';
import { shareFile } from '../../lib/save-file';
import { useOrg } from '../../lib/session';
import { type Invoice, invoiceNumber, newestFirst, type Party, payState } from '../../shared';
import { Opening } from './bits';
import { DeliveryCorrection } from './corrections';
import { StockActions } from './take-in';

/** One invoice per delivery, from each supplier (a store asks finance per supplier). */
export function useInvoices(suppliers: Party[] | null, days: number): LoadState<Invoice[]> {
  // A delivery completed before its day is billed already, so look a month ahead too.
  const range = `from=${seoulDate(-days)}&to=${seoulDate(31)}`;
  const state = useLoadAll<{ items: Omit<Invoice, 'supplier'>[] }>(
    suppliers && suppliers.map((s) => `/finance/deliveries?provider_id=${s.id}&${range}`),
  );
  const data =
    state.data && suppliers
      ? newestFirst(
          suppliers.flatMap((supplier, n) =>
            (state.data?.[n]?.items ?? []).map((i) => ({ ...i, supplier })),
          ),
        )
      : null;
  return { ...state, data, loading: state.loading || !suppliers, setData: () => undefined };
}

/** Invoices as a short list; a tap opens the full invoice in its place. */
export function InvoiceList({
  state,
  showSupplier,
  onChanged,
}: {
  state: LoadState<Invoice[]>;
  showSupplier: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.length}
      empty={t('No deliveries billed in these dates.')}
    >
      {(items) => (
        <List testID="invoices">
          {items.map((i, n) => (
            <Opening
              key={i.id}
              first={n === 0}
              testID="invoice-row"
              icon="receipt"
              title={showSupplier ? i.supplier.name : recentDay(i.deliveryDate)}
              sub={`${showSupplier ? `${recentDay(i.deliveryDate)} · ` : ''}${count(i.lines.length, 'item')}`}
              amount={i.totalValue}
              pills={[payState(i)]}
              open={open === i.id}
              onPress={() => setOpen(open === i.id ? null : i.id)}
            >
              <InvoiceBody
                i={i}
                onChanged={() => {
                  void state.reload();
                  onChanged();
                }}
              />
            </Opening>
          ))}
        </List>
      )}
    </Loaded>
  );
}

const Head = ({ children }: { children: string }) => (
  <Txt size={12} w={700} color={C.muted}>
    {children}
  </Txt>
);

function InvoiceBody({ i, onChanged }: { i: Invoice; onChanged: () => void }) {
  const org = useOrg();
  const runs = runsIt(org);
  const [asking, setAsking] = useState(false);
  const approving = useAction();
  const pdf = useAction();
  const pieces = i.lines.reduce((n, l) => n + l.deliveredQuantity, 0);
  const approve = () =>
    approving.run(async () => {
      await api.post(`/deliveries/${i.id}/confirm`);
      good();
      onChanged();
    });
  const download = () =>
    pdf.run(async () => {
      const file = await api.get<Uint8Array>(
        `/finance/deliveries/${i.id}/invoice.pdf?provider_id=${i.supplier.id}&lang=${getLocale()}`,
        { bytes: true },
      );
      await shareFile(`${invoiceNumber(i)}.pdf`, 'application/pdf', file);
    });
  const waiting = i.status === 'change_requested';
  const mayAsk = runs && (i.status === 'completed' || i.status === 'confirmed');
  return (
    <View style={{ gap: 14 }} testID="invoice">
      {i.status === 'completed' && runs ? (
        <Notice testID="invoice-approve">
          <Txt size={14}>
            {t('{name} asks you to approve this delivery. Check what came, then approve it.', {
              name: i.supplier.name,
            })}
          </Txt>
          <Btn
            label={t('Approve delivery')}
            busy={approving.busy}
            onPress={() => void approve()}
            testID="approve-delivery"
          />
          <ErrorNote error={approving.error} />
        </Notice>
      ) : null}
      <Row style={{ alignItems: 'flex-start' }} gap={14}>
        <View style={{ flex: 1 }}>
          <Head>{t('Supplier')}</Head>
          <Txt w={700}>{i.supplier.name}</Txt>
          {i.supplier.address ? <Muted>{i.supplier.address}</Muted> : null}
          {i.supplier.phone ? <Muted>{i.supplier.phone}</Muted> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Head>{t('Bill to')}</Head>
          <Txt w={700}>{org.organization.name}</Txt>
          <Muted>
            {count(i.lines.length, 'item')} · {count(pieces, 'piece')}
          </Muted>
        </View>
      </Row>
      <Txt size={14} w={600} selectable>
        {invoiceNumber(i)}
      </Txt>
      <View style={{ gap: 8 }}>
        {i.lines.map((l, n) => (
          <Row key={`${l.productName}-${n}`} between>
            <View style={{ flex: 1 }}>
              <Txt w={600}>{l.productName}</Txt>
              <Muted>
                {l.deliveredQuantity} × {won(l.unitPrice)}
              </Muted>
            </View>
            <Txt w={700}>{won(l.lineValue)}</Txt>
          </Row>
        ))}
      </View>
      <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
        <Line left={t('Total')} right={won(i.totalValue)} strong />
        {i.paidValue !== null && i.remainingValue !== null ? (
          <>
            <Line left={t('Paid (confirmed)')} right={won(i.paidValue)} muted />
            <Line left={t('Balance due')} right={won(Math.max(0, i.remainingValue))} strong />
          </>
        ) : null}
      </View>
      {waiting ? (
        <>
          <Muted>
            {t(
              'A correction was asked for this delivery. The amounts may change once it is settled.',
            )}
          </Muted>
          <DeliveryCorrection id={i.id} date={i.deliveryDate} onDone={onChanged} />
        </>
      ) : null}
      <StockActions key={i.status} i={i} onChanged={onChanged} />
      {mayAsk && asking ? (
        <DeliveryCorrection
          id={i.id}
          date={i.deliveryDate}
          onDone={() => {
            setAsking(false);
            onChanged();
          }}
        />
      ) : mayAsk ? (
        <Btn
          kind="ghost"
          label={t('Ask for a correction')}
          onPress={() => setAsking(true)}
          testID="ask-correction-open"
        />
      ) : null}
      <Btn
        kind="ghost"
        icon="download"
        label={pdf.busy ? t('Preparing…') : t('Download PDF')}
        disabled={pdf.busy}
        onPress={() => void download()}
        testID="invoice-pdf"
      />
      <ErrorNote error={pdf.error} />
      <Muted>
        {t(
          'Charged for the quantities actually delivered, at the prices on the delivery day. Payments count once {name} confirms them.',
          { name: i.supplier.name },
        )}
      </Muted>
    </View>
  );
}
