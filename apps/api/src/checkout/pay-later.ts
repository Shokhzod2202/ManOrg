import { Errors } from '../common/errors';
import { addDays, localDate } from '../common/time';
import { type Tx } from '../database/prisma-client';

/** Stores in HayPay count days in Seoul, like every other checkout date. */
export const PAY_LATER_TZ = 'Asia/Seoul';
export const PAY_LATER_MAX_WON = 1_000_000;
export const PAY_LATER_MAX_DAYS = 14;

export interface PayLaterOffer {
  /** The most a client may owe here, in won. */
  max: number;
  /** The last day to pay for a purchase made today. */
  payBy: string;
  /** Why this client cannot use it now: no paid purchase here yet, or one is still unpaid. */
  blocked: 'first' | 'owing' | null;
  /** The unpaid purchase, so the screen can open it. */
  owingId: string | null;
}

interface Settings {
  payLaterEnabled: boolean;
  payLaterMax: number;
  payLaterDays: number;
}

/**
 * Decided 2026-12-30: whether this client may pay later here. Null while the store has it off. Only
 * someone who already paid for a purchase at this store, and one unpaid purchase at a time.
 */
export async function payLaterOffer(
  tx: Tx,
  storeId: string,
  userId: string,
  settings: Settings,
  now = new Date(),
): Promise<PayLaterOffer | null> {
  if (!settings.payLaterEnabled) return null;
  const owing = await tx.clientPurchase.findFirst({
    where: {
      organizationId: storeId,
      userId,
      status: 'pending_payment',
      payLaterAt: { not: null },
    },
    select: { id: true },
  });
  const paid = owing
    ? 1
    : await tx.clientPurchase.count({
        where: { organizationId: storeId, userId, status: { in: ['paid', 'checked'] } },
      });
  return {
    max: settings.payLaterMax,
    payBy: addDays(localDate(PAY_LATER_TZ, now), settings.payLaterDays),
    blocked: owing ? 'owing' : paid ? null : 'first',
    owingId: owing?.id ?? null,
  };
}

/** Refuses with the reason, or answers with the last day to pay. */
export async function assertPayLater(
  tx: Tx,
  storeId: string,
  userId: string,
  settings: Settings,
  transfer: number,
): Promise<string> {
  const offer = await payLaterOffer(tx, storeId, userId, settings);
  if (!offer) {
    throw Errors.conflict('PAY_LATER_OFF', 'This store does not offer Pay later.');
  }
  if (offer.blocked === 'owing') {
    throw Errors.conflict('PAY_LATER_OWING', 'Pay the purchase you already owe here first.');
  }
  if (offer.blocked === 'first') {
    throw Errors.conflict(
      'PAY_LATER_FIRST',
      'Pay later opens after your first paid purchase here.',
    );
  }
  if (transfer > offer.max) {
    throw Errors.conflict(
      'PAY_LATER_TOO_MUCH',
      `Pay later is for up to ${offer.max.toLocaleString('en-US')} won.`,
    );
  }
  return offer.payBy;
}
