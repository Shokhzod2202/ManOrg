import { Injectable } from '@nestjs/common';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { Prisma } from '../generated/prisma/client';
import { type StockHistoryQuery } from './sales.schemas';

/** What moved on one day, in units. `other`: counts, write-offs and corrections, signed. */
export interface DayMoves {
  day: string;
  received: number;
  sold: number;
  other: number;
}

/**
 * The stock at the end of each day, oldest first, walked back from what is there now. Movements
 * from before short sales were recorded can add up to less than nothing; a shelf never holds less
 * than 0, so those days say 0.
 */
export function levels(today: string, now: number, days: number, moves: DayMoves[]) {
  const by = new Map(moves.map((m) => [m.day, m]));
  const out: (Omit<DayMoves, 'day'> & { date: string; onHand: number })[] = [];
  let left = now;
  for (let i = 0; i < days; i++) {
    const date = addDays(today, -i);
    const { received = 0, sold = 0, other = 0 } = by.get(date) ?? {};
    out.push({ date, received, sold, other, onHand: Math.max(0, left) });
    left -= received - sold + other;
  }
  return out.reverse();
}

/**
 * Owner, 2027-01-01 (Stock Statistics): how much was in stock on each of the last days, and what
 * came in and went out, for the whole store or one product. Each movement counts on the day it
 * happened (a sale brought in later for an earlier day is on that day), and a sale of more than
 * was there takes only what was there. Units only, so anyone who may see the stock may see it.
 */
@Injectable()
export class StockHistoryService {
  constructor(private readonly db: DatabaseService) {}

  history(user: AuthUser, org: OrgContext, q: StockHistoryQuery) {
    const organizationId = org.organizationId;
    return this.db.run(dbContext(user, org), async (tx) => {
      const { timezone: tz } = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { timezone: true },
      });
      let product: { id: string; name: string } | null = null;
      if (q.productId) {
        product = await tx.product.findFirst({
          where: { id: q.productId, organizationId, deletedAt: null },
          select: { id: true, name: true },
        });
        if (!product) throw Errors.notFound('Product');
      }
      const today = localDate(tz);
      const since = zonedToUtc(addDays(today, -(q.days - 1)), '00:00', tz);
      const only = product ? Prisma.sql`AND m.product_id = ${product.id}::uuid` : Prisma.empty;
      const moves = await tx.$queryRaw<DayMoves[]>`
        SELECT to_char(COALESCE(m.occurred_at, m.created_at) AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day,
          COALESCE(SUM(m.quantity) FILTER (WHERE m.kind = 'receive'), 0)::int AS received,
          COALESCE(-SUM(m.quantity + COALESCE(m.short_quantity, 0))
            FILTER (WHERE m.kind IN ('sale', 'delivery_out')), 0)::int AS sold,
          COALESCE(SUM(m.quantity + COALESCE(m.short_quantity, 0))
            FILTER (WHERE m.kind NOT IN ('receive', 'sale', 'delivery_out')), 0)::int AS other
        FROM stock_movements m
        JOIN products p ON p.id = m.product_id AND p.organization_id = m.organization_id
        WHERE m.organization_id = ${organizationId}::uuid
          AND p.deleted_at IS NULL
          AND COALESCE(m.occurred_at, m.created_at) >= ${since}
          ${only}
        GROUP BY 1`;
      const now = await tx.stockLot.aggregate({
        where: {
          organizationId,
          product: { deletedAt: null, ...(product ? { id: product.id } : {}) },
        },
        _sum: { quantity: true },
      });
      return { asOf: today, product, days: levels(today, now._sum.quantity ?? 0, q.days, moves) };
    });
  }
}
