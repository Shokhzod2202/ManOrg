import { api, ApiError, t, won } from '@manorg/app-native';
import { type Payment, splitPayment, type Unpaid } from '../shared';
import { seoulDate } from './days';

/**
 * A supplier confirms a payment a store sent: it is split over the store's unpaid deliveries,
 * oldest first, and the server checks the split again. `org` is the supplier, when it is not the
 * organization that is open.
 */
export async function confirmPayment(
  p: Pick<Payment, 'id' | 'contractor'>,
  amount: number,
  date: string,
  org?: string,
): Promise<void> {
  const owed = await api.get<{ items: Unpaid[] }>(
    `/finance/deliveries?contractor_id=${p.contractor!.id}&from=${seoulDate(-339)}&to=${seoulDate(60)}`,
    { org },
  );
  const { allocations, left } = splitPayment(amount, owed.items);
  if (left > 0)
    throw new ApiError(
      400,
      'OVER_BALANCE',
      t('This is {left} more than the store owes for delivered goods. Lower the amount.', {
        left: won(left),
      }),
    );
  await api.post(
    `/payments/${p.id}/approve`,
    { approvedAmount: amount, paymentDate: date, allocations },
    { org },
  );
}
