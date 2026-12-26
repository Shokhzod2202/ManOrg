import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { RUNS_STORE } from '../common/memberships';
import { type AuthUser, dbContext, type OrgContext } from '../common/request-context';
import { addDays } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { switchOrganization, type Tx } from '../database/prisma-client';
import { Prisma } from '../generated/prisma/client';
import { deliveryDays, localNow, type OrderTerms } from '../market/order-terms';
import { NotificationsService } from '../notifications/notifications.service';

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Decided 2026-12-14 (owner): one order reminder, like a calendar alert. `daysBefore` counts back
 * from the delivery day (0 is the day itself); null is the last day to order, as before.
 */
export interface Reminder {
  daysBefore: number | null;
  time: string;
}
export interface PromptInput {
  version: number;
  enabled: boolean;
  /** Older screens send only `time`: one reminder on the last day to order. */
  time?: string;
  reminders?: Reminder[];
}
/** At most this many reminders, and this many days ahead (the days the job looks at). */
export const MAX_REMINDERS = 5;
export const MAX_DAYS_BEFORE = 14;
export interface AutoConfirmInput {
  autoConfirm: boolean;
  autoConfirmMax: number | null;
}
export interface StandingInput {
  version: number;
  enabled: boolean;
  weekdays: number[];
  lines: { productId: string; quantity: number }[];
}
interface StandingLine {
  productId: string;
  quantity: number;
}

/**
 * Decided 2026-12-10 (owner): order automation between a distributor and its stores.
 * - Order prompts: on the last day to order for a delivery day, at the distributor's chosen time,
 *   each store without an order for that day is asked to order; the order screen opens with its
 *   usual quantities as grey guesses to accept or change. Once per delivery day.
 *   Decided 2026-12-14 (owner): several reminders, like calendar alerts, each N days before the
 *   delivery day or on the last day to order, at its own time. Each is sent once per store and
 *   delivery day, only while that store can still order for it. A reminder on the delivery day
 *   itself (0 days before) is instead "your delivery is today", sent to a store that has an order
 *   for today whose delivery is not done yet.
 * - Standing orders: a store saves a repeating order per supplier and its delivery weekdays. From
 *   the day before the last day to order, it becomes a saved order (truck draft) for the person
 *   who set it up, who is asked to confirm it. Never placed on its own; a draft already open for
 *   that supplier is left alone.
 * - Auto-confirm: a trusted store's orders are confirmed at once, up to a limit (OrdersService).
 * Bakeries are unchanged.
 */
@Injectable()
export class OrderAutomationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ------------------------------------------------------------------ distributor side

  get(user: AuthUser, org: OrgContext) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), (tx) => this.present(tx, org.organizationId));
  }

  savePrompt(user: AuthUser, org: OrgContext, input: PromptInput) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const id = org.organizationId;
      const before = await tx.orderPromptSetting.findUnique({ where: { organizationId: id } });
      if ((before?.version ?? 0) !== input.version) throw Errors.versionConflict();
      const reminders = tidyReminders(
        input.reminders ?? (input.time ? [{ daysBefore: null, time: input.time }] : []),
      );
      if (input.enabled && !reminders.length)
        throw Errors.validation({ reminders: ['Add at least one reminder, or switch them off.'] });
      // `time` keeps a time that older code understands: the last-day reminder's, else the first.
      const time =
        reminders.find((r) => r.daysBefore === null)?.time ??
        reminders[0]?.time ??
        before?.time ??
        '09:00';
      const data = {
        enabled: input.enabled,
        time,
        reminders: reminders as unknown as object[],
        updatedById: user.userId,
      };
      if (before) {
        const r = await tx.orderPromptSetting.updateMany({
          where: { organizationId: id, version: input.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (r.count !== 1) throw Errors.versionConflict();
      } else {
        await tx.orderPromptSetting.create({ data: { ...data, organizationId: id } });
      }
      await this.audit.record(tx, {
        organizationId: id,
        actor: actorFor(user),
        action: 'order_prompts.update',
        entity: 'order_prompt_setting',
        entityId: id,
        before: before ? { enabled: before.enabled, reminders: remindersOf(before) } : null,
        after: { enabled: input.enabled, reminders },
      });
      return this.present(tx, id);
    });
  }

  setAutoConfirm(user: AuthUser, org: OrgContext, contractorId: string, input: AutoConfirmInput) {
    this.assertDistributor(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const link = await tx.contractorLink.findFirst({
        where: {
          organizationId: org.organizationId,
          contractorOrgId: contractorId,
          status: 'approved',
        },
        select: { id: true, autoConfirm: true, autoConfirmMax: true },
      });
      if (!link) throw Errors.notFound('Store');
      await tx.contractorLink.update({
        where: { id: link.id },
        data: { autoConfirm: input.autoConfirm, autoConfirmMax: input.autoConfirmMax },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'contractor_link.auto_confirm_set',
        entity: 'contractor_link',
        entityId: link.id,
        before: { autoConfirm: link.autoConfirm, autoConfirmMax: link.autoConfirmMax },
        after: { ...input },
      });
      return this.present(tx, org.organizationId);
    });
  }

  private async present(tx: Tx, sellerId: string) {
    const [p, links] = await Promise.all([
      tx.orderPromptSetting.findUnique({ where: { organizationId: sellerId } }),
      tx.contractorLink.findMany({
        where: { organizationId: sellerId, status: 'approved' },
        select: {
          contractor: { select: { id: true, name: true } },
          autoConfirm: true,
          autoConfirmMax: true,
          orderPromptedFor: true,
        },
      }),
    ]);
    return {
      prompt: {
        version: p?.version ?? 0,
        enabled: p?.enabled ?? false,
        time: p?.time ?? '09:00',
        reminders: p ? remindersOf(p) : [{ daysBefore: null, time: '09:00' }],
      },
      stores: links
        .sort((a, b) => a.contractor.name.localeCompare(b.contractor.name))
        .map((l) => ({
          contractor: l.contractor,
          autoConfirm: l.autoConfirm,
          autoConfirmMax: l.autoConfirmMax,
          promptedFor: l.orderPromptedFor ? iso(l.orderPromptedFor) : null,
        })),
    };
  }

  // ------------------------------------------------------------------ store side

  listStanding(user: AuthUser, org: OrgContext) {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), (tx) => this.presentStanding(tx, org.organizationId));
  }

  saveStanding(user: AuthUser, org: OrgContext, supplierId: string, input: StandingInput) {
    this.assertStore(org);
    return this.db.run(dbContext(user, org), async (tx) => {
      const storeId = org.organizationId;
      const link = await tx.contractorLink.findFirst({
        where: { organizationId: supplierId, contractorOrgId: storeId, status: 'approved' },
        select: { deliveryWeekdays: true, bakery: { select: { type: true } } },
      });
      if (!link || link.bakery.type !== 'distributor') throw Errors.notFound('Supplier');
      const weekdays = [...new Set(input.weekdays)].sort();
      const lines = merge(input.lines);
      if (input.enabled && (!weekdays.length || !lines.length))
        throw Errors.validation({
          standing: ['Choose at least one day and one product, or switch it off.'],
        });
      if (link.deliveryWeekdays.length) {
        const off = weekdays.filter((d) => !link.deliveryWeekdays.includes(d));
        if (off.length)
          throw Errors.validation({ weekdays: ['This supplier does not deliver on those days.'] });
      }
      await this.checkProducts(tx, supplierId, storeId, lines);
      const before = await tx.standingOrder.findUnique({
        where: {
          organizationId_supplierOrgId: { organizationId: storeId, supplierOrgId: supplierId },
        },
      });
      if ((before?.version ?? 0) !== input.version) throw Errors.versionConflict();
      const data = {
        enabled: input.enabled,
        weekdays,
        lines: lines as unknown as object[],
        updatedById: user.userId,
      };
      if (before) {
        const r = await tx.standingOrder.updateMany({
          where: { id: before.id, version: input.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (r.count !== 1) throw Errors.versionConflict();
      } else {
        await tx.standingOrder.create({
          data: {
            ...data,
            organizationId: storeId,
            supplierOrgId: supplierId,
            createdById: user.userId,
          },
        });
      }
      await this.audit.record(tx, {
        organizationId: storeId,
        actor: actorFor(user),
        action: 'standing_order.save',
        entity: 'standing_order',
        entityId: supplierId,
        before: before
          ? { enabled: before.enabled, weekdays: before.weekdays, lines: before.lines }
          : null,
        after: { enabled: input.enabled, weekdays, lines },
      });
      return this.presentStanding(tx, storeId);
    });
  }

  private async presentStanding(tx: Tx, storeId: string) {
    const links = await tx.contractorLink.findMany({
      where: { contractorOrgId: storeId, status: 'approved', bakery: { type: 'distributor' } },
      select: {
        organizationId: true,
        deliveryWeekdays: true,
        bakery: { select: { id: true, name: true } },
      },
    });
    const rows = await tx.standingOrder.findMany({ where: { organizationId: storeId } });
    const items = [];
    for (const l of links.sort((a, b) => a.bakery.name.localeCompare(b.bakery.name))) {
      const row = rows.find((r) => r.supplierOrgId === l.organizationId);
      const lines = (row?.lines ?? []) as unknown as StandingLine[];
      items.push({
        supplier: l.bakery,
        deliveryWeekdays: l.deliveryWeekdays,
        enabled: row?.enabled ?? false,
        weekdays: row?.weekdays ?? [],
        lines: await this.named(tx, l.organizationId, storeId, lines),
        version: row?.version ?? 0,
        lastDraftedFor: row?.lastDraftedFor ? iso(row.lastDraftedFor) : null,
      });
    }
    return { items };
  }

  /** Lines with the supplier's product names; the transaction returns to the store. */
  private async named(tx: Tx, supplierId: string, storeId: string, lines: StandingLine[]) {
    if (!lines.length) return [];
    await switchOrganization(tx, supplierId);
    const products = await tx.product.findMany({
      where: { id: { in: lines.map((l) => l.productId) }, organizationId: supplierId },
      select: { id: true, name: true, available: true, deletedAt: true },
    });
    await switchOrganization(tx, storeId);
    const by = new Map(products.map((p) => [p.id, p]));
    return lines.map((l) => {
      const p = by.get(l.productId);
      return {
        productId: l.productId,
        name: p?.name ?? '',
        quantity: l.quantity,
        available: !!p && p.available && !p.deletedAt,
      };
    });
  }

  private async checkProducts(tx: Tx, supplierId: string, storeId: string, lines: StandingLine[]) {
    if (!lines.length) return;
    await switchOrganization(tx, supplierId);
    const ok = await tx.product.findMany({
      where: {
        id: { in: lines.map((l) => l.productId) },
        organizationId: supplierId,
        deletedAt: null,
        hidden: false,
      },
      select: { id: true },
    });
    await switchOrganization(tx, storeId);
    const have = new Set(ok.map((p) => p.id));
    const bad = lines.filter((l) => !have.has(l.productId));
    if (bad.length)
      throw Errors.validation({
        lines: bad.map((l) => `${l.productId} is not one of this supplier's products.`),
      });
  }

  // ------------------------------------------------------------------ the job

  /**
   * Every 5 minutes: order reminders (each at most once per store and delivery day) and standing
   * orders (at most once per delivery day).
   */
  async runDue(now = new Date()): Promise<{ prompts: number; standing: number }> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        where: { type: 'distributor' },
        select: { id: true, name: true, timezone: true, orderCutoffTime: true },
      }),
    );
    let prompts = 0;
    let standing = 0;
    for (const o of orgs) {
      const local = localNow(o.timezone ?? 'Asia/Seoul', now);
      const r = await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const prompt = await tx.orderPromptSetting.findUnique({ where: { organizationId: o.id } });
        const links = await tx.contractorLink.findMany({
          where: { organizationId: o.id, status: 'approved' },
          select: {
            id: true,
            contractorOrgId: true,
            deliveryWeekdays: true,
            cutoffDaysBefore: true,
            cutoffTime: true,
            orderPromptedFor: true,
            orderRemindersSent: true,
          },
        });
        const reminders = prompt?.enabled ? remindersOf(prompt) : [];
        const ahead = Math.max(14, ...reminders.map((r) => (r.daysBefore ?? 0) + 1));
        let p = 0;
        let s = 0;
        for (const l of links) {
          const terms: OrderTerms = {
            deliveryWeekdays: l.deliveryWeekdays,
            cutoffDaysBefore: l.cutoffDaysBefore,
            cutoffTime: l.cutoffTime ?? o.orderCutoffTime,
          };
          // Only days the store can still order for: a reminder after the cut-off is never sent.
          const open = deliveryDays(terms, local.today, local.now, ahead).filter((d) => d.open);
          for (const r of reminders) {
            if (local.now < r.time) continue;
            if (r.daysBefore === 0) {
              if (await this.deliveryToday(tx, o, l, r, local.today)) p++;
              continue;
            }
            // The delivery day this reminder is for today: N days ahead, or the one whose last
            // day to order is today.
            const d =
              r.daysBefore === null
                ? open.find((x) => x.orderBy.date === local.today)
                : open.find((x) => x.date === addDays(local.today, r.daysBefore ?? 0));
            if (!d) continue;
            if (await this.promptStore(tx, o, l, d, r, local.today)) p++;
          }
          s += await this.standingFor(tx, o, l.contractorOrgId, open, local.today);
        }
        return { p, s };
      });
      prompts += r.p;
      standing += r.s;
    }
    return { prompts, standing };
  }

  private async hasOrder(tx: Tx, sellerId: string, storeId: string, date: string) {
    const o = await tx.order.findFirst({
      where: {
        organizationId: sellerId,
        contractorOrgId: storeId,
        deliveryDate: day(date),
        status: 'placed',
      },
      select: { id: true },
    });
    return !!o;
  }

  private async promptStore(
    tx: Tx,
    seller: { id: string; name: string },
    l: {
      id: string;
      contractorOrgId: string;
      orderPromptedFor: Date | null;
      orderRemindersSent: Prisma.JsonValue;
    },
    d: { date: string; orderBy: { date: string; time: string } },
    r: Reminder,
    today: string,
  ): Promise<boolean> {
    const key = reminderKey(r);
    const date = d.date;
    // Asked before this change (one reminder, on the last day to order): not asked again.
    if (
      r.daysBefore === null &&
      l.orderPromptedFor &&
      iso(l.orderPromptedFor) === date &&
      !sentOf(l.orderRemindersSent)[date]
    )
      return false;
    if (!(await this.claimReminder(tx, l, date, key, today))) return false;
    if (await this.hasOrder(tx, seller.id, l.contractorOrgId, date)) return false;
    await this.tell(
      tx,
      seller.id,
      l.contractorOrgId,
      null,
      'order.prompt',
      {
        sellerId: seller.id,
        sellerName: seller.name,
        deliveryDate: date,
        orderBy: d.orderBy.time,
        orderByDate: d.orderBy.date,
        // 1 when orders close on a later day than this reminder (the message says which day).
        closesLater: d.orderBy.date > today ? 1 : 0,
      },
      key,
    );
    return true;
  }

  /**
   * Decided 2026-12-14 (owner): the reminder on the delivery day tells a store with an order for
   * today that its delivery is today (with the expected time when the seller set one). Not sent
   * once that delivery is completed.
   */
  private async deliveryToday(
    tx: Tx,
    seller: { id: string; name: string },
    l: { id: string; contractorOrgId: string; orderRemindersSent: Prisma.JsonValue },
    r: Reminder,
    today: string,
  ): Promise<boolean> {
    const order = await tx.order.findFirst({
      where: {
        organizationId: seller.id,
        contractorOrgId: l.contractorOrgId,
        deliveryDate: day(today),
        status: 'placed',
      },
      select: { id: true, expectedTime: true },
    });
    if (!order) return false;
    const done = await tx.delivery.findFirst({
      where: {
        organizationId: seller.id,
        contractorOrgId: l.contractorOrgId,
        deliveryDate: day(today),
        status: { not: 'draft' },
      },
      select: { id: true },
    });
    if (done) return false;
    const key = reminderKey(r);
    if (!(await this.claimReminder(tx, l, today, key, today, false))) return false;
    await this.tell(
      tx,
      seller.id,
      l.contractorOrgId,
      null,
      'order.delivery_today',
      {
        sellerId: seller.id,
        sellerName: seller.name,
        deliveryDate: today,
        orderId: order.id,
        expectedTime: order.expectedTime ?? '',
      },
      key,
    );
    return true;
  }

  /**
   * Marks one reminder as sent for one store and delivery day. Claimed before sending, by
   * comparing the whole sent list, so two API instances never send the same one twice.
   */
  private async claimReminder(
    tx: Tx,
    l: { id: string; orderRemindersSent: Prisma.JsonValue },
    date: string,
    key: string,
    today: string,
    /** Order reminders also mark the day the store was last asked to order. */
    asked = true,
  ): Promise<boolean> {
    let current = l.orderRemindersSent;
    for (let tries = 0; tries < 3; tries++) {
      const sent = sentOf(current);
      if (sent[date]?.includes(key)) return false;
      const next: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(sent)) if (k >= today) next[k] = v;
      next[date] = [...(next[date] ?? []), key];
      const claimed = await tx.contractorLink.updateMany({
        where: {
          id: l.id,
          orderRemindersSent:
            current === null
              ? { equals: Prisma.DbNull }
              : { equals: current as Prisma.InputJsonValue },
        },
        data: {
          orderRemindersSent: next,
          ...(asked ? { orderPromptedFor: day(date) } : {}),
        },
      });
      if (claimed.count === 1) {
        l.orderRemindersSent = next;
        return true;
      }
      const fresh = await tx.contractorLink.findUnique({
        where: { id: l.id },
        select: { orderRemindersSent: true },
      });
      if (!fresh) return false;
      current = fresh.orderRemindersSent;
    }
    return false;
  }

  /**
   * From the day before the last day to order, the store's standing order for the next matching
   * delivery day becomes a draft for the person who set it up, who is asked to confirm it.
   */
  private async standingFor(
    tx: Tx,
    seller: { id: string; name: string },
    storeId: string,
    open: { date: string; orderBy: { date: string; time: string } }[],
    today: string,
  ): Promise<number> {
    await switchOrganization(tx, storeId);
    try {
      const so = await tx.standingOrder.findUnique({
        where: {
          organizationId_supplierOrgId: { organizationId: storeId, supplierOrgId: seller.id },
        },
      });
      if (!so?.enabled || !so.weekdays.length) return 0;
      const next = open.find((d) => so.weekdays.includes(new Date(day(d.date)).getUTCDay()));
      if (!next || today < addDays(next.orderBy.date, -1)) return 0;
      if (so.lastDraftedFor && iso(so.lastDraftedFor) === next.date) return 0;
      const claimed = await tx.standingOrder.updateMany({
        where: { id: so.id, version: so.version },
        data: { lastDraftedFor: day(next.date), version: { increment: 1 } },
      });
      if (claimed.count !== 1) return 0;
      await switchOrganization(tx, seller.id);
      const placed = await this.hasOrder(tx, seller.id, storeId, next.date);
      const lines = (so.lines as unknown as StandingLine[]) ?? [];
      const named = await this.named(tx, seller.id, seller.id, lines);
      const usable = named.filter((l) => l.available);
      await switchOrganization(tx, storeId);
      if (placed || !usable.length) return 0;
      // Only the person who set it up, while still an admin or manager; else all of them.
      const member = await tx.membership.findFirst({
        where: {
          organizationId: storeId,
          userId: so.createdById,
          status: 'active',
          ...RUNS_STORE,
        },
        select: { userId: true },
      });
      let drafted = false;
      if (member) {
        const openDraft = await tx.orderDraft.findFirst({
          where: {
            organizationId: storeId,
            userId: member.userId,
            supplierOrgId: seller.id,
            closedAt: null,
          },
          select: { id: true },
        });
        if (!openDraft) {
          await tx.orderDraft.create({
            data: {
              organizationId: storeId,
              userId: member.userId,
              supplierOrgId: seller.id,
              deliveryDate: day(next.date),
              source: 'standing_order',
              lines: usable.map((l) => ({
                productId: l.productId,
                quantity: l.quantity,
                name: l.name,
                unitPrice: null,
              })),
            },
          });
          drafted = true;
        }
      }
      await switchOrganization(tx, seller.id);
      await this.tell(
        tx,
        seller.id,
        storeId,
        member ? [member.userId] : null,
        'order.standing_due',
        {
          sellerId: seller.id,
          sellerName: seller.name,
          deliveryDate: next.date,
          orderBy: next.orderBy.time,
          drafted: drafted ? 1 : 0,
          left: lines.length - usable.length,
        },
      );
      return 1;
    } finally {
      await switchOrganization(tx, seller.id);
    }
  }

  /** Kept with the seller; the store's people get it under the store's notification rules. */
  private async tell(
    tx: Tx,
    sellerId: string,
    storeId: string,
    userIds: string[] | null,
    type: 'order.prompt' | 'order.standing_due' | 'order.delivery_today',
    payload: Record<string, string | number>,
    /** Which reminder, when a store may get several for one delivery day. */
    variant?: string,
  ) {
    let to = userIds;
    if (!to) {
      await switchOrganization(tx, storeId);
      const admins = await tx.membership.findMany({
        where: { organizationId: storeId, status: 'active', ...RUNS_STORE },
        select: { userId: true },
      });
      await switchOrganization(tx, sellerId);
      to = admins.map((a) => a.userId);
    }
    await this.notifications.notify(tx, {
      organizationId: sellerId,
      userIds: to,
      type,
      payload,
      audienceOrgId: storeId,
      dedupeKey: `${type}:${sellerId}:${storeId}:${payload.deliveryDate}${variant ? `:${variant}` : ''}`,
    });
  }

  private assertDistributor(org: OrgContext) {
    if (org.organizationType !== 'distributor') throw Errors.forbidden();
  }

  private assertStore(org: OrgContext) {
    if (org.organizationType !== 'contractor') throw Errors.forbidden();
  }
}

/** A reminder's identity for "already sent": when it goes, not which row of the list it is. */
function reminderKey(r: Reminder): string {
  return `${r.daysBefore ?? 'last'}@${r.time}`;
}

function sentOf(v: Prisma.JsonValue): Record<string, string[]> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, string[]> = {};
  for (const [k, list] of Object.entries(v))
    if (Array.isArray(list)) out[k] = list.filter((x): x is string => typeof x === 'string');
  return out;
}

/** The saved reminders; before 2026-12-14 that was one, on the last day to order at `time`. */
export function remindersOf(p: { time: string; reminders: Prisma.JsonValue }): Reminder[] {
  if (!Array.isArray(p.reminders)) return [{ daysBefore: null, time: p.time }];
  return tidyReminders(
    p.reminders.flatMap((r) =>
      r && typeof r === 'object' && !Array.isArray(r) && typeof r.time === 'string'
        ? [{ daysBefore: typeof r.daysBefore === 'number' ? r.daysBefore : null, time: r.time }]
        : [],
    ),
  );
}

/**
 * The same reminder twice is kept once. Sorted like a calendar's alerts: the last day to order
 * first, then the earliest (most days before), then by time.
 */
export function tidyReminders(list: Reminder[]): Reminder[] {
  const seen = new Set<string>();
  const out: Reminder[] = [];
  for (const r of list) {
    const k = reminderKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ daysBefore: r.daysBefore, time: r.time });
  }
  const rank = (r: Reminder) => (r.daysBefore === null ? Infinity : r.daysBefore);
  return out.sort((a, b) => rank(b) - rank(a) || a.time.localeCompare(b.time));
}

function merge(lines: StandingLine[]): StandingLine[] {
  const by = new Map<string, number>();
  for (const l of lines) by.set(l.productId, (by.get(l.productId) ?? 0) + l.quantity);
  return [...by].map(([productId, quantity]) => ({ productId, quantity }));
}
