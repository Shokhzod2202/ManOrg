import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { verifyPassword } from '../auth/password';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import {
  type DeleteHabitsInput,
  type HabitKey,
  learned,
  type RecordHabitInput,
  RESTORE_DAYS,
} from './habits';

const readCounts = (v: unknown): Record<string, number> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          (e): e is [string, number] => typeof e[1] === 'number',
        ),
      )
    : {};

const DAY_MS = 86_400_000;
/** The job's own id, as other daily jobs use; audit rows name it as the actor. */
const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';

/**
 * Decided 2026-12-10 (owner): what the app learned about this person in this organization, for
 * smart defaults. Each person sees and changes only their own; recording a screen choice is not
 * audited (like the orders view and supplier order). Decided 2026-12-10 (owner, SDD-1 to SDD-7):
 * deleting is hard and undoable. One wrong guess is forgotten with one tap; deleting everything
 * takes DELETE and the password. Either way the items go to Recently deleted, stop being used at
 * once, can be restored for 30 days and are then removed for good by a daily job. Deletes,
 * restores and the final removal are audited.
 */
@Injectable()
export class HabitsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.userHabit.findMany({
        where: { organizationId: org.organizationId, userId: user.userId, deletedAt: null },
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

  /**
   * Counts the choice. A choice waiting in Recently deleted is not learned again until it is
   * restored or removed for good, so restoring never mixes old and new picks.
   */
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
      if (row?.deletedAt) return { key: input.key, value: null };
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

  /** SDD-2: forget one choice (a wrong guess); it goes to Recently deleted. */
  forget(user: AuthUser, org: OrgContext, key: HabitKey) {
    return this.markDeleted(user, org, key, 'habits.forget');
  }

  /** SDD-4: delete one kind of choice or all of them, with DELETE and the password. */
  async remove(user: AuthUser, org: OrgContext, input: DeleteHabitsInput) {
    if (user.viaBot) throw Errors.forbidden('Only the person can delete what was learned.');
    await this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      const me = await tx.user.findUnique({
        where: { id: user.userId },
        select: { passwordHash: true },
      });
      if (!me?.passwordHash)
        throw Errors.validation({
          password: ['Set a password in Settings → Account first, then try again.'],
        });
      if (!(await verifyPassword(me.passwordHash, input.password)))
        throw Errors.validation({ password: ['Your password is incorrect.'] });
    });
    return this.markDeleted(user, org, input.scope, 'habits.delete');
  }

  private markDeleted(
    user: AuthUser,
    org: OrgContext,
    scope: HabitKey | 'all',
    action: 'habits.forget' | 'habits.delete',
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const where = {
        organizationId: org.organizationId,
        userId: user.userId,
        deletedAt: null,
        ...(scope === 'all' ? {} : { key: scope }),
      };
      const keys = (await tx.userHabit.findMany({ where, select: { key: true } })).map(
        (r) => r.key,
      );
      const now = new Date();
      await tx.userHabit.updateMany({ where, data: { deletedAt: now } });
      if (keys.length)
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action,
          entity: 'user',
          entityId: user.userId,
          before: { keys },
          after: { deletedAt: now.toISOString(), removeAfter: removeAfter(now) },
        });
      return { deleted: keys.length, removeAfter: removeAfter(now) };
    });
  }

  /** SDD-5: what is waiting in Recently deleted, with the day each is removed for good. */
  deleted(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.userHabit.findMany({
        where: {
          organizationId: org.organizationId,
          userId: user.userId,
          deletedAt: { not: null },
        },
        orderBy: { deletedAt: 'desc' },
      });
      return {
        items: rows.map((r) => ({
          key: r.key,
          counts: readCounts(r.counts),
          uses: r.uses,
          deletedAt: r.deletedAt!.toISOString(),
          removeAfter: removeAfter(r.deletedAt!),
        })),
      };
    });
  }

  /** SDD-5: bring one choice or all of them back, as they were. */
  restore(user: AuthUser, org: OrgContext, scope: HabitKey | 'all') {
    return this.db.run(dbContext(user, org), async (tx) => {
      const where = {
        organizationId: org.organizationId,
        userId: user.userId,
        deletedAt: { not: null },
        ...(scope === 'all' ? {} : { key: scope }),
      };
      const keys = (await tx.userHabit.findMany({ where, select: { key: true } })).map(
        (r) => r.key,
      );
      if (!keys.length) throw Errors.notFound('Deleted item');
      await tx.userHabit.updateMany({ where, data: { deletedAt: null } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'habits.restore',
        entity: 'user',
        entityId: user.userId,
        before: { keys, deleted: true },
        after: { keys, deleted: false },
      });
      return { restored: keys.length };
    });
  }

  /**
   * SDD-6: the daily job removes items deleted more than 30 days ago. This is personal data the
   * person asked to remove (owner approval in docs/DECISIONS.md), so the rows are deleted; an
   * audit row per person keeps which choices went and when.
   */
  async purge(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - RESTORE_DAYS * DAY_MS);
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({ select: { id: true } }),
    );
    let removed = 0;
    for (const o of orgs) {
      removed += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const rows = await tx.userHabit.findMany({
          where: { organizationId: o.id, deletedAt: { lt: cutoff } },
          select: { id: true, userId: true, key: true },
        });
        if (!rows.length) return 0;
        await tx.userHabit.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
        const byUser = new Map<string, string[]>();
        for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r.key]);
        for (const [userId, keys] of byUser)
          await this.audit.record(tx, {
            organizationId: o.id,
            actor: { type: 'user', id: SYSTEM_USER },
            action: 'habits.purge',
            entity: 'user',
            entityId: userId,
            before: { keys },
            after: null,
          });
        return rows.length;
      });
    }
    return removed;
  }
}

function removeAfter(deletedAt: Date): string {
  return new Date(deletedAt.getTime() + RESTORE_DAYS * DAY_MS).toISOString();
}
