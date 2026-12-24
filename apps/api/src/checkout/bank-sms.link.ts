import { type Tx } from '../database/prisma-client';
import { amountWithinBand } from './bank-sms.match';

const OPEN = ['unmatched', 'unparsed', 'ambiguous'];
/** A deposit can come a little before the client taps "sent". */
const EARLY_MS = 30 * 60_000;
const WINDOW_MS = 48 * 3_600_000;

/**
 * Decided 2026-12-24 (owner, the 24 Dec transfer): when a person approves a transfer, the bank
 * message that was waiting for it is linked to it, so the deposit no longer reads "Needs a
 * person". The message is one not yet used, of this store, that arrived from 30 minutes before
 * the transfer was marked sent until now (at most 48 hours ago), for 95% to 105% of the amount.
 * The exact amount comes first, then the one nearest in time. Nothing is linked when none fits.
 * Returns the message id, for the caller's audit row.
 */
export async function linkDepositByHand(
  tx: Tx,
  input: {
    organizationId: string;
    kind: 'purchase' | 'coupon';
    id: string;
    amount: number;
    sentAt: Date | null;
    /** The person approving. */
    by: string;
  },
): Promise<string | null> {
  if (!input.sentAt || input.amount <= 0) return null;
  const now = Date.now();
  const from = Math.max(input.sentAt.getTime() - EARLY_MS, now - WINDOW_MS);
  const open = await tx.bankSmsMessage.findMany({
    where: {
      organizationId: input.organizationId,
      result: { in: OPEN },
      purchaseId: null,
      couponOrderId: null,
      amount: { not: null },
      createdAt: { gte: new Date(from) },
    },
    select: { id: true, amount: true, createdAt: true },
  });
  const sent = input.sentAt.getTime();
  const pick = open
    .filter((m) => m.amount !== null && amountWithinBand(input.amount, m.amount, 'normal'))
    .sort(
      (a, b) =>
        Number(a.amount !== input.amount) - Number(b.amount !== input.amount) ||
        Math.abs(a.createdAt.getTime() - sent) - Math.abs(b.createdAt.getTime() - sent),
    )[0];
  if (!pick) return null;
  const claimed = await tx.bankSmsMessage.updateMany({
    where: { id: pick.id, result: { in: OPEN }, purchaseId: null, couponOrderId: null },
    data: {
      result: 'approved',
      purchaseId: input.kind === 'purchase' ? input.id : null,
      couponOrderId: input.kind === 'coupon' ? input.id : null,
      // Shown as matchKind by_hand (the column's check allows only the automatic kinds).
      matchKind: null,
      matchLevel: null,
      linkedBy: input.by,
      matchScore: null,
      amountDiffers: pick.amount !== input.amount,
    },
  });
  return claimed.count === 1 ? pick.id : null;
}
