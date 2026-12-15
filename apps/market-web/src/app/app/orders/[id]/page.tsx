'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { OrderDetail } from '../../../../components/order-detail';
import type { Order } from '../../../../components/order-process';
import { Loaded } from '../../../../components/ui';
import { get } from '../../../../lib/api';
import { t } from '../../../../lib/i18n';
import { useLoad } from '../../../../lib/use-load';

/** One store's order (decided 2026-12-10, owner); the card itself is OrderDetail. */
export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const order = useLoad(() => get<Order>(`/orders/${id}`), [id]);
  return (
    <div className="stack" data-testid="order-page">
      <Link href="/app/orders" className="small">
        ‹ {t('Orders')}
      </Link>
      <Loaded state={order}>
        {(o) => (
          <OrderDetail o={o} reload={() => void order.reload()} set={order.setData} storeLink />
        )}
      </Loaded>
    </div>
  );
}
