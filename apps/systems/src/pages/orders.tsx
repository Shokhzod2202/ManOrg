import { useState } from 'react';
import { RefreshControl } from 'react-native';
import { Loaded, Page, useLoad } from '@manorg/app-native';
import { useAgain } from '../lib/again';
import { useOrg } from '../lib/session';
import { OrderCard } from '../parts/selling/order';
import { SellerOrders } from '../parts/selling/orders';
import type { SellerOrder } from '../shared';
import { Invoices } from './invoices';
import { ProducerOrdersPage } from './producer-orders';
import type { PageProps } from './props';

/** A producer's board, or a distributor's orders from its stores. A store has Invoices instead; old links open those. */
export function SellerOrdersPage(props: PageProps) {
  const org = useOrg();
  const [round, setRound] = useState(0);
  if (org.organization.type === 'provider') return <ProducerOrdersPage {...props} />;
  if (org.organization.type !== 'distributor') return <Invoices {...props} />;
  return (
    <Page
      bottom={props.bottom}
      refresh={<RefreshControl refreshing={false} onRefresh={() => setRound((n) => n + 1)} />}
      testID="seller-orders"
    >
      <SellerOrders key={round} />
    </Page>
  );
}

/** One store's order: where it is, the next step, the products and the delivery. */
export function SellerOrderPage({ path, bottom }: PageProps) {
  const id = path.split('?')[0]!.split('/').at(-1)!;
  const order = useLoad<SellerOrder>(`/orders/${id}`);
  useAgain(order.reload);
  return (
    <Page
      bottom={bottom}
      refresh={<RefreshControl refreshing={false} onRefresh={() => void order.reload()} />}
      testID="seller-order"
    >
      <Loaded state={order}>
        {(o) => (
          <OrderCard o={o} reload={() => void order.reload()} set={order.setData} storeLink />
        )}
      </Loaded>
    </Page>
  );
}
