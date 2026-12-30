import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { actorFor, AuditService } from '../audit/audit.service';
import { metresBetween } from '../common/distance';
import { Errors } from '../common/errors';
import { isSeller } from '../common/org-types';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { addDays, localDate, localTime, timeToHhmm } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { planRoute } from './route-plan';

export const deliveryRouteQuery = z.object({
  date: z.iso.date().optional(),
  driver_id: z.uuid().optional(),
});
export const arrangeRouteSchema = z.strictObject({
  date: z.iso.date(),
  orderIds: z
    .array(z.uuid())
    .min(1)
    .max(100)
    .refine((v) => new Set(v).size === v.length, 'Each order once.'),
  /** `mine`: exactly this order. `shortest`: forget it and go back to the shortest. */
  order: z.enum(['mine', 'shortest']),
});

const DONE = ['completed', 'confirmed', 'change_requested'];
/** The same as Today's Orders: how far back an undelivered order still waits. */
const LOOKBACK_DAYS = 14;
const LAST = 1_000_000;
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * Decided 2026-12-30: a day's deliveries in the order to drive them. It opens on the earliest day
 * that still has something to deliver (never "tomorrow"), so it does not change at midnight, and
 * delivered stops keep their place, so the order does not change while the driver is on the way.
 */
@Injectable()
export class DeliveryRouteService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  route(user: AuthUser, org: OrgContext, q: z.infer<typeof deliveryRouteQuery>) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), (tx) =>
      this.read(tx, org.organizationId, q.date, q.driver_id),
    );
  }

  /** The person's own order of stops. A driver arranges only the orders they drive. */
  arrange(user: AuthUser, org: OrgContext, input: z.infer<typeof arrangeRouteSchema>) {
    if (!isSeller(org.organizationType)) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const orders = await tx.order.findMany({
        where: {
          id: { in: input.orderIds },
          organizationId: org.organizationId,
          status: 'placed',
          deliveryDate: dayOf(input.date),
        },
        select: { id: true, driverId: true, routePosition: true },
      });
      if (orders.length !== input.orderIds.length)
        throw Errors.validation({ orderIds: ['Send orders of this delivery day.'] });
      if (!orgCan(org, 'orders.edit') && orders.some((o) => o.driverId !== user.userId))
        throw Errors.forbidden();
      // The order's version stays: where it comes in the route is not a change to the order.
      for (const [i, id] of input.orderIds.entries())
        await tx.order.update({
          where: { id },
          data: { routePosition: input.order === 'mine' ? i + 1 : null },
        });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'order.route',
        entity: 'organization',
        entityId: org.organizationId,
        before: {
          date: input.date,
          positions: Object.fromEntries(orders.map((o) => [o.id, o.routePosition])),
        },
        after: { date: input.date, order: input.order, orderIds: input.orderIds },
      });
      return this.read(tx, org.organizationId, input.date);
    });
  }

  private async read(tx: Tx, organizationId: string, date?: string, driverId?: string) {
    const seller = await tx.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { name: true, timezone: true, latitude: true, longitude: true },
    });
    const since = addDays(localDate(seller.timezone), -LOOKBACK_DAYS);
    const from = date && date < since ? date : since;
    const orders = await tx.order.findMany({
      where: { organizationId, status: 'placed', deliveryDate: { gte: dayOf(from) } },
      select: {
        id: true,
        deliveryDate: true,
        expectedTime: true,
        driverId: true,
        routePosition: true,
        contractorOrgId: true,
        contractor: {
          select: { id: true, name: true, address: true, latitude: true, longitude: true },
        },
        lines: { select: { quantity: true } },
      },
      orderBy: [{ deliveryDate: 'asc' }, { createdAt: 'asc' }],
    });
    const deliveries = new Map(
      (
        await tx.delivery.findMany({
          where: { organizationId, deliveryDate: { gte: dayOf(from) } },
          select: { contractorOrgId: true, deliveryDate: true, status: true, windowStart: true },
        })
      ).map((d) => [`${d.contractorOrgId}:${isoOf(d.deliveryDate)}`, d]),
    );
    const usual = new Map(
      (
        await tx.contractorLink.findMany({
          where: { organizationId },
          select: { contractorOrgId: true, approxStart: true },
        })
      ).map((l) => [l.contractorOrgId, l.approxStart]),
    );
    const all = orders.map((o) => {
      const day = isoOf(o.deliveryDate);
      const delivery = deliveries.get(`${o.contractorOrgId}:${day}`);
      const approx = usual.get(o.contractorOrgId);
      return {
        orderId: o.id,
        date: day,
        store: { id: o.contractor.id, name: o.contractor.name, address: o.contractor.address },
        latitude: o.contractor.latitude === null ? null : Number(o.contractor.latitude),
        longitude: o.contractor.longitude === null ? null : Number(o.contractor.longitude),
        time:
          o.expectedTime ??
          (delivery?.windowStart ? localTime(seller.timezone, delivery.windowStart) : null) ??
          (approx ? timeToHhmm(approx) : null),
        driverId: o.driverId,
        delivered: !!delivery && DONE.includes(delivery.status),
        products: o.lines.length,
        units: o.lines.reduce((n, l) => n + l.quantity, 0),
        position: o.routePosition,
      };
    });
    const waiting = new Map<string, number>();
    for (const o of all) if (!o.delivered) waiting.set(o.date, (waiting.get(o.date) ?? 0) + 1);
    const shownDate = date ?? [...waiting.keys()].sort()[0] ?? null;
    const ofDay = all.filter((o) => o.date === shownDate);
    const names = await tx.user.findMany({
      where: { id: { in: ofDay.flatMap((o) => (o.driverId ? [o.driverId] : [])) } },
      select: { id: true, name: true },
    });
    const drivers = names
      .map((u) => ({ ...u, stops: ofDay.filter((o) => o.driverId === u.id).length }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const mine = driverId ? ofDay.filter((o) => o.driverId === driverId) : ofDay;

    const start =
      seller.latitude !== null && seller.longitude !== null
        ? { latitude: Number(seller.latitude), longitude: Number(seller.longitude) }
        : null;
    const shortest = planRoute(
      start,
      mine.flatMap((o) =>
        o.latitude !== null && o.longitude !== null
          ? [{ ...o, id: o.orderId, latitude: o.latitude, longitude: o.longitude }]
          : [],
      ),
    );
    const arranged = shortest.some((o) => o.position !== null);
    // An order that came after the person arranged the stops waits at the end.
    const placed = arranged
      ? [...shortest].sort((a, b) => (a.position ?? LAST) - (b.position ?? LAST))
      : shortest;
    let at = start;
    let metres = 0;
    const stops = placed.map(({ id: _id, position, ...o }) => {
      const leg = at ? Math.round(metresBetween(at, o)) : 0;
      at = { latitude: o.latitude, longitude: o.longitude };
      metres += leg;
      return { ...o, legMetres: leg, addedLater: arranged && position === null };
    });
    return {
      date: shownDate,
      days: [...waiting].map(([d, n]) => ({ date: d, stops: n })),
      drivers,
      start: start && { name: seller.name, ...start },
      arranged,
      metres,
      stops,
      /** Stores that have not set their place: they cannot be on the map. */
      unplaced: mine
        .filter((o) => o.latitude === null || o.longitude === null)
        .map(({ position: _p, latitude: _a, longitude: _b, ...o }) => o),
    };
  }
}
