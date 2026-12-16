import { orgPeople } from '../common/memberships';
import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { localDate, localTime, timeToHhmm, weekdayIn } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { packPriceAt } from '../ingredients/ingredients.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  type CreateIngredientOrderInput,
  type SetIngredientOrderPriceInput,
  type UpdateIngredientOrderInput,
} from './tasks.schemas';

type Step = 'fulfil' | 'check';

/** Decided 2026-12-03: "Remind again" works once an hour per order. */
export const REMIND_EVERY_MS = 60 * 60 * 1000;

const taskTitle = (quantity: number, name: string) =>
  `Order ${quantity} pack${quantity === 1 ? '' : 's'} of ${name}`;

/** ING-5 to ING-7: employees order ingredients to the admin; each order is an admin task. */
@Injectable()
export class IngredientOrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** ING-5: the order arrives as a task for the admins and keeps the price in force now. */
  create(user: AuthUser, org: OrgContext, input: CreateIngredientOrderInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const ingredient = await tx.ingredient.findFirst({
        where: { id: input.ingredientId, organizationId: org.organizationId, deletedAt: null },
      });
      if (!ingredient) throw Errors.validation({ ingredientId: ['Not an ingredient here.'] });
      // Decided 2026-12-03: one open order per ingredient; ordering again changes that order.
      // The lock keeps two people ordering at the same moment from both getting through.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'ingredient-order:' + ingredient.id}))`;
      const open = await tx.ingredientOrder.findFirst({
        where: {
          organizationId: org.organizationId,
          ingredientId: ingredient.id,
          status: 'requested',
        },
        select: { quantity: true },
      });
      if (open)
        throw Errors.conflict(
          'ALREADY_ORDERED',
          `${ingredient.name} is already asked for (${open.quantity} packs, not bought yet). Change that order's amount instead.`,
        );
      const requester = (await orgPeople(tx, org.organizationId, [user.userId])).get(
        user.userId,
      ) ?? { name: '' };
      const task = await tx.task.create({
        data: {
          organizationId: org.organizationId,
          assigneeId: null,
          createdById: user.userId,
          taskType: 'ingredient_order',
          title: taskTitle(input.quantity, ingredient.name),
          description: [`Requested by ${requester.name}. Source: ${ingredient.source}.`, input.note]
            .filter(Boolean)
            .join('\n'),
        },
      });
      const order = await tx.ingredientOrder.create({
        data: {
          organizationId: org.organizationId,
          ingredientId: ingredient.id,
          requestedById: user.userId,
          quantity: input.quantity,
          packPrice: await packPriceAt(tx, ingredient.id, new Date()),
          note: input.note ?? null,
          taskId: task.id,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'ingredient_order.create',
        entity: 'ingredient_order',
        entityId: order.id,
        after: order,
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: await this.notifications.admins(tx, org.organizationId),
        type: 'ingredient.ordered',
        payload: {
          ingredientOrderId: order.id,
          taskId: task.id,
          ingredient: ingredient.name,
          quantity: input.quantity,
        },
      });
      return this.present(tx, org, order.id);
    });
  }

  /**
   * Decided 2026-12-03: everyone in the organization sees every order (prices only with
   * ingredients.readPrices), so nobody orders twice and whoever receives the goods can check them.
   */
  list(user: AuthUser, org: OrgContext, status?: 'requested' | 'fulfilled' | 'checked') {
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.ingredientOrder.findMany({
        where: {
          organizationId: org.organizationId,
          ...(status ? { status } : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
        take: 500,
      });
      return {
        items: await Promise.all(rows.map((r) => this.present(tx, org, r.id))),
        nextCursor: null,
      };
    });
  }

  /** Decided 2026-12-03: change the amount or note while nobody has bought it; audited. */
  update(user: AuthUser, org: OrgContext, id: string, input: UpdateIngredientOrderInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.ingredientOrder.findFirst({
        where: { id, organizationId: org.organizationId },
        include: { ingredient: { select: { name: true } } },
      });
      if (!before) throw Errors.notFound('Ingredient order');
      const quantity = input.quantity ?? before.quantity;
      const note = input.note === undefined ? before.note : input.note || null;
      if (quantity === before.quantity && note === before.note)
        throw Errors.validation({ quantity: ['Nothing changes.'] });
      const result = await tx.ingredientOrder.updateMany({
        where: { id, status: 'requested', version: before.version },
        data: { quantity, note, version: { increment: 1 } },
      });
      if (result.count !== 1) {
        if (before.status !== 'requested')
          throw Errors.conflict('WRONG_STATUS', 'It is already bought; order it again instead.');
        throw Errors.versionConflict();
      }
      if (before.taskId && quantity !== before.quantity)
        await tx.task.update({
          where: { id: before.taskId },
          data: { title: taskTitle(quantity, before.ingredient.name), version: { increment: 1 } },
        });
      const { ingredient: _name, ...old } = before;
      const after = await tx.ingredientOrder.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'ingredient_order.edit',
        entity: 'ingredient_order',
        entityId: id,
        before: old,
        after,
      });
      if (quantity !== before.quantity)
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: (await this.notifications.admins(tx, org.organizationId)).filter(
            (u) => u !== user.userId,
          ),
          type: 'ingredient.changed',
          payload: {
            ingredientOrderId: id,
            ingredient: before.ingredient.name,
            quantity,
            from: before.quantity,
            byId: user.userId,
          },
        });
      return this.present(tx, org, id);
    });
  }

  /**
   * Decided 2026-12-08: an admin logs the pack price paid while shopping, before or after marking
   * it bought (not once it has arrived). Audited. With fromNow the ingredient gets a new price row
   * effective now, so later orders use it; older rows stay as they are.
   */
  setPrice(user: AuthUser, org: OrgContext, id: string, input: SetIngredientOrderPriceInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.ingredientOrder.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Ingredient order');
      const result = await tx.ingredientOrder.updateMany({
        where: { id, status: { in: ['requested', 'fulfilled'] }, version: before.version },
        data: { packPrice: input.packPrice, version: { increment: 1 } },
      });
      if (result.count !== 1) {
        if (before.status === 'checked')
          throw Errors.conflict('WRONG_STATUS', 'It has already arrived; its price is closed.');
        throw Errors.versionConflict();
      }
      const after = await tx.ingredientOrder.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'ingredient_order.price',
        entity: 'ingredient_order',
        entityId: id,
        before,
        after,
      });
      if (input.fromNow) {
        const current = await packPriceAt(tx, before.ingredientId, new Date());
        if (current !== input.packPrice) {
          const price = await tx.ingredientPrice.create({
            data: {
              organizationId: org.organizationId,
              ingredientId: before.ingredientId,
              packPrice: input.packPrice,
              createdById: user.userId,
            },
          });
          await this.audit.record(tx, {
            organizationId: org.organizationId,
            actor: actorFor(user),
            action: 'ingredient.price_set',
            entity: 'ingredient',
            entityId: before.ingredientId,
            before: current === null ? null : { packPrice: current },
            after: {
              packPrice: input.packPrice,
              effectiveFrom: price.effectiveFrom,
              priceId: price.id,
              ingredientOrderId: id,
            },
          });
        }
      }
      return this.present(tx, org, id);
    });
  }

  /**
   * Decided 2026-12-03: "Remind again" sends the admins another notice about an order nobody has
   * bought yet, at most once an hour (counted from the order or the last reminder).
   */
  remind(user: AuthUser, org: OrgContext, id: string, now = new Date()) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.ingredientOrder.findFirst({
        where: { id, organizationId: org.organizationId },
        include: { ingredient: { select: { name: true } } },
      });
      if (!before) throw Errors.notFound('Ingredient order');
      if (before.status !== 'requested')
        throw Errors.conflict('WRONG_STATUS', 'It is already bought.');
      const last = before.remindedAt ?? before.createdAt;
      if (now.getTime() - last.getTime() < REMIND_EVERY_MS)
        throw Errors.conflict(
          'REMINDED_RECENTLY',
          'The admins were told less than an hour ago. Remind again later.',
        );
      const result = await tx.ingredientOrder.updateMany({
        where: { id, status: 'requested', version: before.version },
        data: { remindedAt: now, remindCount: { increment: 1 }, version: { increment: 1 } },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      const { ingredient: _name, ...old } = before;
      const after = await tx.ingredientOrder.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'ingredient_order.remind',
        entity: 'ingredient_order',
        entityId: id,
        before: old,
        after,
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: await this.notifications.admins(tx, org.organizationId),
        type: 'ingredient.reminder',
        payload: {
          ingredientOrderId: id,
          ingredient: before.ingredient.name,
          quantity: before.quantity,
          count: after.remindCount,
          byId: user.userId,
        },
      });
      return this.present(tx, org, id);
    });
  }

  /** ING-6: requested, then fulfilled, then checked; each step records who and when. */
  advance(user: AuthUser, org: OrgContext, id: string, step: Step) {
    const from = step === 'fulfil' ? 'requested' : 'fulfilled';
    const to = step === 'fulfil' ? 'fulfilled' : 'checked';
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.ingredientOrder.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Ingredient order');
      const now = new Date();
      const result = await tx.ingredientOrder.updateMany({
        where: { id, status: from },
        data:
          step === 'fulfil'
            ? {
                status: to,
                fulfilledById: user.userId,
                fulfilledAt: now,
                version: { increment: 1 },
              }
            : { status: to, checkedById: user.userId, checkedAt: now, version: { increment: 1 } },
      });
      if (result.count !== 1) {
        throw Errors.conflict('WRONG_STATUS', `Only a ${from} order can be marked ${to}.`);
      }
      if (step === 'check' && before.taskId) {
        await tx.task.update({
          where: { id: before.taskId },
          data: {
            status: 'done',
            completedAt: now,
            completedById: user.userId,
            version: { increment: 1 },
          },
        });
      }
      const after = await tx.ingredientOrder.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: `ingredient_order.${step}`,
        entity: 'ingredient_order',
        entityId: id,
        before,
        after,
      });
      if (step === 'fulfil') {
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: [before.requestedById],
          type: 'ingredient.fulfilled',
          payload: { ingredientOrderId: id },
        });
      } else {
        // Decided 2026-12-16 (owner): everyone in the bakery hears what arrived and can be used,
        // not only the person who asked. The person who checked it already knows.
        const ingredient = await tx.ingredient.findUniqueOrThrow({
          where: { id: before.ingredientId },
          select: { name: true, packQuantity: true, packUnit: true },
        });
        const staff = await tx.membership.findMany({
          where: { organizationId: org.organizationId, status: 'active', removedAt: null },
          select: { userId: true },
        });
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: staff.map((m) => m.userId).filter((u) => u !== user.userId),
          type: 'ingredient.arrived',
          payload: {
            ingredientOrderId: id,
            ingredient: ingredient.name,
            quantity: before.quantity,
            packQuantity: Number(ingredient.packQuantity),
            packUnit: ingredient.packUnit,
          },
        });
      }
      return this.present(tx, org, id);
    });
  }

  /**
   * ING-7: when an ingredient's weekly ordering time comes, its responsible employees get one
   * notification for that day. Called by the reminder timer; safe to call repeatedly.
   */
  async sendDueReminders(now = new Date()): Promise<number> {
    let sent = 0;
    // The job reads each organization inside its own tenant context.
    const organizations = await this.listOrganizations();
    for (const org of organizations) {
      sent += await this.db.run({ organizationId: org.id, userId: null }, async (tx) => {
        const weekday = weekdayIn(org.timezone, now);
        const time = localTime(org.timezone, now);
        const date = localDate(org.timezone, now);
        const due = await tx.ingredient.findMany({
          where: {
            organizationId: org.id,
            deletedAt: null,
            orderScheduleDay: weekday,
            orderScheduleTime: { not: null },
          },
          include: { responsibilities: { select: { employeeId: true } } },
        });
        let count = 0;
        for (const ingredient of due) {
          if (timeToHhmm(ingredient.orderScheduleTime!) > time) continue;
          await this.notifications.notify(tx, {
            organizationId: org.id,
            userIds: ingredient.responsibilities.map((r) => r.employeeId),
            type: 'ingredient.due',
            payload: { ingredientId: ingredient.id, name: ingredient.name, date },
            dedupeKey: `ingredient.due:${ingredient.id}:${date}`,
          });
          count += ingredient.responsibilities.length;
        }
        return count;
      });
    }
    return sent;
  }

  /** Every organization (decided 2026-11-29: contractors too), read as a system user. */
  private async listOrganizations() {
    return this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        select: { id: true, timezone: true },
      }),
    );
  }

  private async present(tx: Tx, org: OrgContext, id: string) {
    const o = await tx.ingredientOrder.findUniqueOrThrow({
      where: { id },
      include: {
        ingredient: {
          select: { id: true, name: true, source: true, packQuantity: true, packUnit: true },
        },
      },
    });
    const ids = [o.requestedById, o.fulfilledById, o.checkedById].filter((x): x is string => !!x);
    // Decided 2026-11-29: as the organization names them.
    const people = [...(await orgPeople(tx, o.organizationId, ids)).values()].map((x) => ({
      id: x.id,
      name: x.name,
    }));
    const person = (pid: string | null) =>
      pid ? (people.find((p) => p.id === pid) ?? null) : null;
    return {
      id: o.id,
      ingredient: {
        id: o.ingredient.id,
        name: o.ingredient.name,
        source: o.ingredient.source,
        packQuantity: Number(o.ingredient.packQuantity.toString()),
        packUnit: o.ingredient.packUnit,
      },
      quantity: o.quantity,
      ...(orgCan(org, 'ingredients.readPrices') ? { packPrice: o.packPrice } : {}),
      note: o.note,
      status: o.status,
      requestedBy: person(o.requestedById),
      fulfilledBy: person(o.fulfilledById),
      fulfilledAt: o.fulfilledAt,
      checkedBy: person(o.checkedById),
      checkedAt: o.checkedAt,
      remindedAt: o.remindedAt,
      remindCount: o.remindCount,
      version: o.version,
      taskId: o.taskId,
      createdAt: o.createdAt,
    };
  }
}

/** Placeholder identity for scheduled jobs; organizations are readable by any signed-in user. */
const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
