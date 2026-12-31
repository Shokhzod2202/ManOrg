import { useState } from 'react';
import { RefreshControl } from 'react-native';
import { ErrorNote, H2, Page, t, useLoad } from '@manorg/app-native';
import { useAgain } from '../lib/again';
import type { Supplier } from '../lib/suppliers';
import { RangePicker } from '../parts/invoices/bits';
import { CorrectionsWaiting } from '../parts/invoices/corrections';
import { InvoiceList, useInvoices } from '../parts/invoices/invoice';
import { MyChangeHistory, MyChangesWaiting, OrderRows, ordersPath } from '../parts/invoices/orders';
import { openOrders, type Order, type Party } from '../shared';
import type { PageProps } from './props';

export const partyOf = (s: Supplier): Party => ({
  id: s.organization.id,
  name: s.organization.name,
  address: s.organization.address,
  phone: s.organization.phone,
});

/** Orders on their way on top, then the invoices of what came: of every supplier, or of one. */
export function OrdersAndInvoices({ suppliers }: { suppliers: Supplier[] | null }) {
  const one = suppliers?.length === 1 ? suppliers[0]!.organization.id : null;
  const [days, setDays] = useState(90);
  const [round, setRound] = useState(0);
  const orders = useLoad<{ items: Order[] }>(ordersPath());
  const invoices = useInvoices(suppliers?.map(partyOf) ?? null, days);
  useAgain(orders.reload);
  const mine = (orders.data?.items ?? [])
    .filter((o) => !one || o.provider.id === one)
    .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate));
  const open = openOrders(mine, invoices.data ?? []);
  const changed = () => {
    setRound((n) => n + 1);
    void orders.reload();
    void invoices.reload();
  };
  const supplierOf = (id: string) => mine.find((o) => o.id === id)?.provider.name;
  return (
    <>
      {one ? null : (
        <>
          <CorrectionsWaiting key={`c${round}`} onChanged={changed} />
          <MyChangesWaiting key={`w${round}`} supplierOf={supplierOf} />
        </>
      )}
      {open.length ? (
        <>
          <H2>{t('Open orders')}</H2>
          <OrderRows orders={open} showSupplier={!one} onChanged={changed} />
        </>
      ) : null}
      <ErrorNote error={orders.error} />
      <H2>{t('Invoices')}</H2>
      <RangePicker days={days} onDays={setDays} />
      <InvoiceList
        state={invoices}
        showSupplier={!one}
        onChanged={() => {
          setRound((n) => n + 1);
        }}
      />
      {one ? null : <MyChangeHistory key={`h${round}`} supplierOf={supplierOf} />}
    </>
  );
}

/** A store's open orders and invoices, from every supplier. */
export function Invoices({ bottom }: PageProps) {
  const list = useLoad<{ items: Supplier[] }>('/market/suppliers');
  const [round, setRound] = useState(0);
  return (
    <Page
      bottom={bottom}
      testID="invoices-page"
      refresh={<RefreshControl refreshing={false} onRefresh={() => setRound((n) => n + 1)} />}
    >
      <ErrorNote error={list.error} />
      <OrdersAndInvoices
        key={round}
        suppliers={list.data?.items.filter((s) => s.status === 'approved') ?? null}
      />
    </Page>
  );
}
