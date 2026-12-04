import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Expense, type OperationManual } from '../generated/prisma/client';
import {
  type CreateExpenseInput,
  type CreateManualInput,
  type ListExpensesInput,
  type ListManualsInput,
  type UpdateExpenseInput,
  type UpdateManualInput,
} from './workplace.schemas';

const day = (d: string) => new Date(`${d}T00:00:00Z`);

/**
 * Store platform M4 (docs/store/DESIGN.md section 8): operation manuals (the store app's name for
 * recipes, with no product) and one-off expenses. Admins write; staff read manuals. Audited.
 */
@Injectable()
export class WorkplaceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private manual(m: OperationManual) {
    return {
      id: m.id,
      title: m.title,
      description: m.description,
      category: m.category,
      rules: m.rules as string[],
      steps: m.steps as { id: string; title: string; text: string; timerSeconds?: number }[],
      archived: m.archivedAt !== null,
      createdById: m.createdById,
      updatedAt: m.updatedAt,
      version: m.version,
    };
  }

  listManuals(user: AuthUser, org: OrgContext, q: ListManualsInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.operationManual.findMany({
        where: {
          organizationId: org.organizationId,
          archivedAt: q.archived ? { not: null } : null,
          ...(q.q ? { title: { contains: q.q, mode: 'insensitive' as const } } : {}),
        },
        orderBy: [{ category: { sort: 'asc', nulls: 'last' } }, { title: 'asc' }],
      });
      return { items: rows.map((m) => this.manual(m)), nextCursor: null };
    });
  }

  getManual(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const m = await tx.operationManual.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!m) throw Errors.notFound('Operation manual');
      return this.manual(m);
    });
  }

  createManual(user: AuthUser, org: OrgContext, input: CreateManualInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const m = await tx.operationManual.create({
        data: {
          organizationId: org.organizationId,
          title: input.title,
          description: input.description,
          category: input.category ?? null,
          rules: input.rules,
          steps: input.steps,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'operation_manual.create',
        entity: 'operation_manual',
        entityId: m.id,
        after: this.manual(m),
      });
      return this.manual(m);
    });
  }

  updateManual(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: UpdateManualInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.operationManual.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Operation manual');
      const { archived, ...fields } = input;
      const result = await tx.operationManual.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...fields,
          ...(archived !== undefined
            ? { archivedAt: archived ? (before.archivedAt ?? new Date()) : null }
            : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await tx.operationManual.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'operation_manual.update',
        entity: 'operation_manual',
        entityId: id,
        before: this.manual(before),
        after: this.manual(after),
      });
      return this.manual(after);
    });
  }

  private expense(e: Expense) {
    return {
      id: e.id,
      spentOn: e.spentOn.toISOString().slice(0, 10),
      category: e.category,
      description: e.description,
      amount: e.amount,
      paidTo: e.paidTo,
      voided: e.voidedAt !== null,
      createdById: e.createdById,
      version: e.version,
    };
  }

  listExpenses(user: AuthUser, org: OrgContext, q: ListExpensesInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.expense.findMany({
        where: {
          organizationId: org.organizationId,
          spentOn: { gte: day(q.from), lte: day(q.to) },
          ...(q.category ? { category: q.category } : {}),
        },
        orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }],
      });
      const live = rows.filter((r) => !r.voidedAt);
      const byCategory = new Map<string, number>();
      for (const r of live)
        byCategory.set(r.category, (byCategory.get(r.category) ?? 0) + r.amount);
      return {
        items: rows.map((e) => this.expense(e)),
        total: live.reduce((s, r) => s + r.amount, 0),
        byCategory: [...byCategory.entries()]
          .map(([category, amount]) => ({ category, amount }))
          .sort((a, b) => b.amount - a.amount),
        nextCursor: null,
      };
    });
  }

  createExpense(user: AuthUser, org: OrgContext, input: CreateExpenseInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const e = await tx.expense.create({
        data: {
          organizationId: org.organizationId,
          spentOn: day(input.spentOn),
          category: input.category,
          description: input.description,
          amount: input.amount,
          paidTo: input.paidTo ?? null,
          createdById: user.userId,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'expense.create',
        entity: 'expense',
        entityId: e.id,
        after: this.expense(e),
      });
      return this.expense(e);
    });
  }

  /** Edits or voids an expense; a voided expense stays in the list and out of the totals. */
  updateExpense(
    user: AuthUser,
    org: OrgContext,
    id: string,
    version: number,
    input: UpdateExpenseInput,
  ) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.expense.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Expense');
      const result = await tx.expense.updateMany({
        where: { id, organizationId: org.organizationId, version },
        data: {
          ...(input.spentOn !== undefined ? { spentOn: day(input.spentOn) } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.amount !== undefined ? { amount: input.amount } : {}),
          ...(input.paidTo !== undefined ? { paidTo: input.paidTo } : {}),
          ...(input.voided !== undefined
            ? { voidedAt: input.voided ? (before.voidedAt ?? new Date()) : null }
            : {}),
          version: { increment: 1 },
        },
      });
      if (result.count === 0) throw Errors.versionConflict();
      const after = await tx.expense.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: input.voided ? 'expense.void' : 'expense.update',
        entity: 'expense',
        entityId: id,
        before: this.expense(before),
        after: this.expense(after),
      });
      return this.expense(after);
    });
  }

  /** Store platform M5: this organization's plan, as the system admin set it. */
  subscription(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const s = await tx.subscription.findUnique({
        where: { organizationId: org.organizationId },
        include: { plan: true },
      });
      if (!s)
        return {
          plan: { code: 'beta', name: 'Free beta', priceMonthly: 0 },
          status: 'trial',
          trialEndsAt: null,
          currentPeriodEnd: null,
        };
      return {
        plan: { code: s.plan.code, name: s.plan.name, priceMonthly: s.plan.priceMonthly },
        status: s.status,
        trialEndsAt: s.trialEndsAt,
        currentPeriodEnd: s.currentPeriodEnd,
      };
    });
  }
}
