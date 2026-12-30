import { addDays, localDate, zonedToUtc } from '../common/time';
import { type Tx } from '../database/prisma-client';

/** Sales over this many days set how fast each item sells. */
export const SALES_DAYS = 28;
/** With less sales history than this, the average still uses at least this many days. */
const MIN_DAYS = 7;

/**
 * How fast each item sells: its sales (and deliveries out, for a distributor) over the last 28
 * days, by when they happened. `sold / days` is the pace per day. When the sales history is
 * shorter, `days` is the days since the first sale, at least 7. One rule for Stock status and for
 * the price cuts suggested on Near expiry.
 */
export async function salesPace(
  tx: Tx,
  organizationId: string,
  tz: string,
  now: Date,
): Promise<{ days: number; sold: Map<string, number> }> {
  const kind = { in: ['sale' as const, 'delivery_out' as const] };
  const since = zonedToUtc(addDays(localDate(tz), -(SALES_DAYS - 1)), '00:00', tz);
  const outflow = await tx.stockMovement.findMany({
    where: {
      organizationId,
      kind,
      OR: [{ occurredAt: { gte: since } }, { occurredAt: null, createdAt: { gte: since } }],
    },
    select: { productId: true, quantity: true },
  });
  // The first sale that happened: back-dated ones by their sale time, others by recording.
  const dated = await tx.stockMovement.findFirst({
    where: { organizationId, kind, occurredAt: { not: null } },
    orderBy: { occurredAt: 'asc' },
    select: { occurredAt: true },
  });
  const live = await tx.stockMovement.findFirst({
    where: { organizationId, kind, occurredAt: null },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  const first = [dated?.occurredAt, live?.createdAt]
    .filter((d): d is Date => !!d)
    .sort((x, y) => x.getTime() - y.getTime())[0];
  const historyDays = Math.ceil((now.getTime() - (first ?? now).getTime()) / 86_400_000);
  const days = Math.min(SALES_DAYS, Math.max(MIN_DAYS, historyDays));
  const sold = new Map<string, number>();
  for (const m of outflow) sold.set(m.productId, (sold.get(m.productId) ?? 0) - m.quantity);
  return { days, sold };
}
