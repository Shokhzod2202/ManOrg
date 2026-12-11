import { Errors } from '../common/errors';
import { type Tx } from '../database/prisma-client';
import { couponGroupOf, writeLedger } from '../checkout/core';

/**
 * HC-9: an approved coupon purchase adds its value to the balance of the store's coupon group
 * now (or the store's own balance).
 */
export async function approveCouponOrder(
  tx: Tx,
  o: { id: string; organizationId: string; userId: string; value: number },
  actorId: string,
  reviewedById: string | null,
  auto: boolean,
) {
  const now = new Date();
  const done = await tx.couponOrder.updateMany({
    where: { id: o.id, status: 'pending_payment' },
    data: {
      status: 'approved',
      reviewedById,
      reviewedAt: reviewedById ? now : null,
      autoApproved: auto,
      version: { increment: 1 },
    },
  });
  if (done.count !== 1) throw Errors.conflict('ALREADY_DECIDED', 'This coupon was decided.');
  await writeLedger(tx, {
    organizationId: o.organizationId,
    userId: o.userId,
    couponGroupId: await couponGroupOf(tx, o.organizationId),
    amount: o.value,
    kind: 'top_up',
    actorId,
    couponOrderId: o.id,
  });
}
