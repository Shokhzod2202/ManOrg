/**
 * How a basket is paid: the same sums as the website's Pay and the server (which counts it all
 * again). Coupons cover what they can; the store's transfer discount is off the transferred part.
 */
export type Way = 'transfer' | 'coupon' | 'mixed';

/** Smart default: all by coupon when it covers the total, else coupon first, else transfer. */
export function suggestedWay(total: number, balance: number, bank: boolean): Way {
  if (total > 0 && balance >= total) return 'coupon';
  return balance > 0 && bank ? 'mixed' : 'transfer';
}

export function payParts(o: {
  total: number;
  balance: number;
  way: Way;
  /** What was typed as "From coupon". */
  couponText: string;
  /** Percent off the transfer part. */
  discountRate: number;
}) {
  const typed = Number(o.couponText.replace(/\D/g, '')) || 0;
  const coupon =
    o.way === 'coupon'
      ? o.total
      : o.way === 'mixed'
        ? Math.max(0, Math.min(typed, o.balance, o.total))
        : 0;
  const discount =
    o.discountRate > 0
      ? Math.floor(((o.total - coupon) * Math.round(o.discountRate * 100)) / 10_000)
      : 0;
  return { coupon, discount, transfer: o.total - coupon - discount };
}
