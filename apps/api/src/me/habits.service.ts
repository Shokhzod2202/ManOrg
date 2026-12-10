import { Injectable } from '@nestjs/common';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { learned, type RecordHabitInput } from './habits';

const readCounts = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          (e): e is [string, number] => typeof e[1] === 'number',
        ),
      )
    : {};

/**
 * Decided 2026-12-10 (owner): what the app learned about this person in this organization, for
 * smart defaults. Each person sees and clears only their own; screen choices are not audited
 * (like the orders view and supplier order).
 */
@Injectable()
export class HabitsService {
  constructor(private readonly db: DatabaseService) {}

  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.userHabit.findMany({
        where: { organizationId: org.organizationId, userId: user.userId },
        orderBy: { key: 'asc' },
      });
      return {
        items: rows.map((r) => {
          const counts = readCounts(r.counts);
          return {
            key: r.key,
            value: learned(counts, r.lastValue),
            lastValue: r.lastValue,
            counts,
            uses: r.uses,
            updatedAt: r.updatedAt.toISOString(),
          };
        }),
      };
    });
  }

  record(user: AuthUser, org: OrgContext, input: RecordHabitInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const where = {
        organizationId_userId_key: {
          organizationId: org.organizationId,
          userId: user.userId,
          key: input.key,
        },
      };
      const row = await tx.userHabit.findUnique({ where });
      const counts = readCounts(row?.counts);
      counts[input.value] = (counts[input.value] ?? 0) + 1;
      await tx.userHabit.upsert({
        where,
        create: {
          organizationId: org.organizationId,
          userId: user.userId,
          key: input.key,
          counts,
          lastValue: input.value,
          uses: 1,
        },
        update: { counts, lastValue: input.value, uses: { increment: 1 } },
      });
      return { key: input.key, value: learned(counts, input.value) };
    });
  }

  /** Forgets everything learned about this person here (their usual orders come from orders). */
  clear(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const { count } = await tx.userHabit.deleteMany({
        where: { organizationId: org.organizationId, userId: user.userId },
      });
      return { cleared: count };
    });
  }
}
