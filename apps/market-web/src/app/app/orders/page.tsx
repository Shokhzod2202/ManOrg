'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { SellerOrders } from '../../../components/seller-orders';
import { useSession } from '../../../lib/session';

export default function Orders() {
  const { org } = useSession();
  const router = useRouter();
  const store = org && org.organization.type !== 'distributor';
  // Decided 2026-12-08 (owner): a store has Invoices instead of Orders; old links land there.
  useEffect(() => {
    if (store) router.replace('/app/invoices');
  }, [store, router]);
  return org?.organization.type === 'distributor' ? <SellerOrders /> : null;
}
