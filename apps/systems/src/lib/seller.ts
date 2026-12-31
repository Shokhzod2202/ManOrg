import { api } from '@manorg/app-native';
import type { SellerDelivery, SellerOrder } from '../shared';

/** Saves the delivered amounts for this order's store and day, then completes the delivery. */
export async function completeDelivery(
  o: SellerOrder,
  amount: (l: SellerOrder['lines'][number]) => number,
): Promise<void> {
  const d = await api.put<SellerDelivery>(`/deliveries/${o.contractor.id}/${o.deliveryDate}`, {
    lines: o.lines.map((l) => ({ productId: l.productId, deliveredQuantity: amount(l) })),
  });
  await api.post(`/deliveries/${d.id}/complete`);
}
