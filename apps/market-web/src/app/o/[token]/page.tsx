import type { Metadata } from 'next';
import { SupplierOrderLink } from '../../../components/supplier-order-link';

/** Decided 2026-12-13 (owner): an order link is for one supplier, so search engines skip it. */
export const metadata: Metadata = { title: 'Order', robots: { index: false, follow: false } };

export default async function OrderLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <SupplierOrderLink token={token} />;
}
