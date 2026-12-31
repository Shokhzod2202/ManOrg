import { type Tx } from '../database/prisma-client';

export const MEMBERSHIP_MAX_PRICE = 1_000_000;
export const MEMBERSHIP_MAX_DAYS = 366;
export const MEMBERSHIP_MAX_PERCENT = 50;
export const DAY_MS = 86_400_000;

/** Every membership that is running or paid for already, the soonest first. */
export function openMemberships(tx: Tx, organizationId: string, userId: string, now = new Date()) {
  return tx.clientMembership.findMany({
    where: { organizationId, userId, endedAt: null, endsAt: { gt: now } },
    orderBy: { startsAt: 'asc' },
  });
}

/** The percent off this client has here now, in hundredths of a percent; 0 for everyone else. */
export async function memberRate(
  tx: Tx,
  organizationId: string,
  userId: string | null,
  now = new Date(),
): Promise<number> {
  if (!userId) return 0;
  const rows = await openMemberships(tx, organizationId, userId, now);
  return Math.max(0, ...rows.filter((m) => m.startsAt <= now).map((m) => m.discountBp));
}

/** What a member pays for an item on the shelf. The part taken off is rounded down. */
export function memberPrice(shelf: number, rateBp: number): number {
  return shelf - Math.floor((shelf * rateBp) / 10_000);
}

/** The money for the time not used yet, rounded in the client's favour. */
export function unusedPart(
  m: { price: number; startsAt: Date; endsAt: Date },
  now = new Date(),
): number {
  const whole = m.endsAt.getTime() - m.startsAt.getTime();
  const rest = m.endsAt.getTime() - Math.max(now.getTime(), m.startsAt.getTime());
  return rest <= 0 ? 0 : Math.min(m.price, Math.ceil((m.price * rest) / whole));
}
