import { Injectable } from '@nestjs/common';
import { shownPhone } from '../checkout/core';
import { Errors } from '../common/errors';
import { toPage } from '../common/pagination';
import { type AuthUser } from '../common/request-context';
import { DatabaseService } from '../database/database.service';
import { type Tx } from '../database/prisma-client';
import { type ListClientsInput } from './platform-admin.schemas';

const DAY = 86_400_000;
/** A client purchase counts as a sale once it is paid (transfer or coupon) or checked. */
const SOLD = ['paid', 'checked', 'approved'];

/** Days as YYYY-MM-DD (Seoul) from `days - 1` days ago to today, for filling gaps in a series. */
function lastDays(days: number): string[] {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' });
  return Array.from({ length: days }, (_, i) =>
    fmt.format(new Date(Date.now() - (days - 1 - i) * DAY)),
  );
}

function series(days: number, rows: { day: string; value: bigint | number | null }[]) {
  const by = new Map(rows.map((r) => [r.day, Number(r.value ?? 0)]));
  return lastDays(days).map((day) => ({ day, value: by.get(day) ?? 0 }));
}

/**
 * Decided 2026-12-11 (owner): the system admin console's statistics, to support and secure the
 * organizations on Haydar.Store: sign-ups, activity, sales, connections, smart defaults and
 * clients. Read only, in platform-admin mode; looking at one organization or client is written
 * to the platform access log.
 */
@Injectable()
export class InsightsService {
  constructor(private readonly db: DatabaseService) {}

  private run<T>(user: AuthUser, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.run({ organizationId: null, userId: user.userId }, async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.platform_admin', 'on', true)`;
      return fn(tx);
    });
  }

  private log(tx: Tx, user: AuthUser, action: string, t: { orgId?: string; userId?: string }) {
    return tx.platformAccessLog.create({
      data: {
        adminUserId: user.userId,
        action,
        targetOrgId: t.orgId ?? null,
        targetUserId: t.userId ?? null,
      },
    });
  }

  /** The whole platform: totals, the last 12 weeks of sign-ups and the last 30 days of trade. */
  stats(user: AuthUser) {
    return this.run(user, async (tx) => {
      const since30 = new Date(Date.now() - 30 * DAY);
      const since7 = new Date(Date.now() - 7 * DAY);
      const [
        byType,
        users,
        clients,
        deleted,
        suspended,
        active7,
        sales,
        purchases,
        weeklyOrgs,
        weeklyUsers,
        dailySales,
        dailyPurchases,
        topStores,
      ] = await Promise.all([
        tx.organization.groupBy({
          by: ['type'],
          where: { deletedAt: null },
          _count: { _all: true },
        }),
        tx.user.count({ where: { deletedAt: null } }),
        tx.clientProfile.count(),
        tx.organization.count({ where: { deletedAt: { not: null } } }),
        tx.organization.count({ where: { suspendedAt: { not: null } } }),
        tx.$queryRaw<{ n: bigint }[]>`
          SELECT count(DISTINCT organization_id) AS n FROM audit_log WHERE at >= ${since7}`,
        tx.$queryRaw<{ amount: bigint | null; items: bigint | null }[]>`
          SELECT sum(-quantity * coalesce(unit_price, 0)) AS amount, sum(-quantity) AS items
          FROM stock_movements
          WHERE kind = 'sale' AND coalesce(occurred_at, created_at) >= ${since30}`,
        tx.$queryRaw<{ n: bigint; amount: bigint | null }[]>`
          SELECT count(*) AS n, sum(total) AS amount FROM client_purchases
          WHERE status = ANY(${SOLD}) AND paid_at >= ${since30}`,
        tx.$queryRaw<{ week: string; type: string; n: bigint }[]>`
          SELECT to_char(date_trunc('week', created_at AT TIME ZONE 'Asia/Seoul'), 'YYYY-MM-DD') AS week,
                 type::text AS type, count(*) AS n
          FROM organizations WHERE created_at >= now() - interval '84 days'
          GROUP BY 1, 2`,
        tx.$queryRaw<{ week: string; n: bigint }[]>`
          SELECT to_char(date_trunc('week', created_at AT TIME ZONE 'Asia/Seoul'), 'YYYY-MM-DD') AS week,
                 count(*) AS n
          FROM users WHERE created_at >= now() - interval '84 days' AND deleted_at IS NULL
          GROUP BY 1`,
        tx.$queryRaw<{ day: string; value: bigint | null }[]>`
          SELECT to_char(coalesce(occurred_at, created_at) AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS day,
                 sum(-quantity * coalesce(unit_price, 0)) AS value
          FROM stock_movements
          WHERE kind = 'sale' AND coalesce(occurred_at, created_at) >= ${since30}
          GROUP BY 1`,
        tx.$queryRaw<{ day: string; value: bigint | null }[]>`
          SELECT to_char(paid_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS day, sum(total) AS value
          FROM client_purchases WHERE status = ANY(${SOLD}) AND paid_at >= ${since30}
          GROUP BY 1`,
        tx.$queryRaw<{ id: string; name: string; amount: bigint | null }[]>`
          SELECT o.id, o.name, sum(-m.quantity * coalesce(m.unit_price, 0)) AS amount
          FROM stock_movements m JOIN organizations o ON o.id = m.organization_id
          WHERE m.kind = 'sale' AND coalesce(m.occurred_at, m.created_at) >= ${since30}
          GROUP BY o.id, o.name ORDER BY amount DESC NULLS LAST LIMIT 5`,
      ]);
      const organizations = { provider: 0, contractor: 0, distributor: 0 };
      for (const row of byType) organizations[row.type] = row._count._all;
      // Twelve Mondays, oldest first, so the chart has every week even when nothing happened.
      const weeks = Array.from({ length: 12 }, (_, i) => {
        const d = new Date(Date.now() - (11 - i) * 7 * DAY);
        const seoul = new Date(d.getTime() + 9 * 3_600_000);
        const wd = (seoul.getUTCDay() + 6) % 7;
        return new Date(seoul.getTime() - wd * DAY).toISOString().slice(0, 10);
      });
      const signUps = weeks.map((week) => {
        const of = (type: string) =>
          Number(weeklyOrgs.find((r) => r.week === week && r.type === type)?.n ?? 0);
        return {
          week,
          provider: of('provider'),
          contractor: of('contractor'),
          distributor: of('distributor'),
          users: Number(weeklyUsers.find((r) => r.week === week)?.n ?? 0),
        };
      });
      return {
        organizations,
        users,
        clients,
        deleted,
        suspended,
        activeOrganizations7d: Number(active7[0]?.n ?? 0),
        sales30d: { amount: Number(sales[0]?.amount ?? 0), items: Number(sales[0]?.items ?? 0) },
        purchases30d: {
          count: Number(purchases[0]?.n ?? 0),
          amount: Number(purchases[0]?.amount ?? 0),
        },
        signUps,
        salesByDay: series(30, dailySales),
        purchasesByDay: series(30, dailyPurchases),
        topStores: topStores.map((s) => ({
          id: s.id,
          name: s.name,
          amount: Number(s.amount ?? 0),
        })),
      };
    });
  }

  /** One organization: activity, sign-ins, sales, orders, clients and smart defaults. */
  organization(user: AuthUser, organizationId: string) {
    return this.run(user, async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: organizationId },
        select: { id: true, type: true },
      });
      if (!org) throw Errors.notFound('Organization');
      const since30 = new Date(Date.now() - 30 * DAY);
      const since7 = new Date(Date.now() - 7 * DAY);
      const [
        actions,
        activeUsers,
        lastActivity,
        signIns,
        sales,
        salesDaily,
        ordersOut,
        ordersIn,
        clients,
        purchases,
        habits,
      ] = await Promise.all([
        tx.$queryRaw<{ day: string; value: bigint }[]>`
          SELECT to_char(at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS day, count(*) AS value
          FROM audit_log WHERE organization_id = ${organizationId}::uuid AND at >= ${since30}
          GROUP BY 1`,
        tx.$queryRaw<{ d7: bigint; d30: bigint }[]>`
          SELECT count(DISTINCT actor_id) FILTER (WHERE at >= ${since7}) AS d7,
                 count(DISTINCT actor_id) AS d30
          FROM audit_log WHERE organization_id = ${organizationId}::uuid AND at >= ${since30}`,
        tx.$queryRaw<{ at: Date | null }[]>`
          SELECT max(at) AS at FROM audit_log WHERE organization_id = ${organizationId}::uuid`,
        tx.$queryRaw<{ n: bigint; people: bigint }[]>`
          SELECT count(*) AS n, count(DISTINCT r.user_id) AS people
          FROM refresh_tokens r
          JOIN memberships m ON m.user_id = r.user_id
            AND m.organization_id = ${organizationId}::uuid AND m.status = 'active'
          WHERE r.created_at >= ${since30}`,
        tx.$queryRaw<{ amount: bigint | null; items: bigint | null }[]>`
          SELECT sum(-quantity * coalesce(unit_price, 0)) AS amount, sum(-quantity) AS items
          FROM stock_movements WHERE organization_id = ${organizationId}::uuid
            AND kind = 'sale' AND coalesce(occurred_at, created_at) >= ${since30}`,
        tx.$queryRaw<{ day: string; value: bigint | null }[]>`
          SELECT to_char(coalesce(occurred_at, created_at) AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS day,
                 sum(-quantity * coalesce(unit_price, 0)) AS value
          FROM stock_movements WHERE organization_id = ${organizationId}::uuid
            AND kind = 'sale' AND coalesce(occurred_at, created_at) >= ${since30}
          GROUP BY 1`,
        tx.order.count({ where: { organizationId, placedAt: { gte: since30 } } }),
        tx.order.count({ where: { contractorOrgId: organizationId, placedAt: { gte: since30 } } }),
        tx.storeClient.count({ where: { organizationId, leftAt: null } }),
        tx.$queryRaw<{ n: bigint; amount: bigint | null }[]>`
          SELECT count(*) AS n, sum(total) AS amount FROM client_purchases
          WHERE organization_id = ${organizationId}::uuid AND status = ANY(${SOLD})
            AND paid_at >= ${since30}`,
        tx.$queryRaw<{ key: string; people: bigint; uses: bigint | null; last: Date | null }[]>`
          SELECT key, count(DISTINCT user_id) AS people, sum(uses) AS uses, max(updated_at) AS last
          FROM user_habits WHERE organization_id = ${organizationId}::uuid AND deleted_at IS NULL
          GROUP BY key ORDER BY uses DESC NULLS LAST`,
      ]);
      await this.log(tx, user, 'organization.insights', { orgId: organizationId });
      return {
        traffic: {
          actionsByDay: series(30, actions),
          activeUsers7d: Number(activeUsers[0]?.d7 ?? 0),
          activeUsers30d: Number(activeUsers[0]?.d30 ?? 0),
          lastActivityAt: lastActivity[0]?.at ?? null,
          signIns30d: Number(signIns[0]?.n ?? 0),
          peopleSignedIn30d: Number(signIns[0]?.people ?? 0),
        },
        sales: {
          amount30d: Number(sales[0]?.amount ?? 0),
          items30d: Number(sales[0]?.items ?? 0),
          byDay: series(30, salesDaily),
        },
        orders: { received30d: ordersOut, placed30d: ordersIn },
        clients: {
          count: clients,
          purchases30d: Number(purchases[0]?.n ?? 0),
          purchasesAmount30d: Number(purchases[0]?.amount ?? 0),
        },
        smartDefaults: habits.map((h) => ({
          key: h.key,
          people: Number(h.people),
          uses: Number(h.uses ?? 0),
          lastUsedAt: h.last,
        })),
      };
    });
  }

  /** Clients (shoppers) with their stores and what they bought, newest first. */
  listClients(user: AuthUser, input: ListClientsInput) {
    return this.run(user, async (tx) => {
      const like = `%${input.q.trim()}%`;
      const rows = await tx.$queryRaw<
        {
          id: string;
          user_id: string;
          name: string;
          email: string | null;
          phone: string;
          created_at: Date;
          stores: bigint;
          purchases: bigint;
          spent: bigint | null;
          last: Date | null;
        }[]
      >`
        SELECT c.id, c.user_id, u.name, u.email, c.phone, c.created_at,
          (SELECT count(*) FROM store_clients s WHERE s.user_id = c.user_id AND s.left_at IS NULL) AS stores,
          (SELECT count(*) FROM client_purchases p WHERE p.user_id = c.user_id AND p.status = ANY(${SOLD})) AS purchases,
          (SELECT sum(total) FROM client_purchases p WHERE p.user_id = c.user_id AND p.status = ANY(${SOLD})) AS spent,
          (SELECT max(paid_at) FROM client_purchases p WHERE p.user_id = c.user_id AND p.status = ANY(${SOLD})) AS last
        FROM client_profiles c JOIN users u ON u.id = c.user_id
        WHERE (${input.q.trim()} = '' OR u.name ILIKE ${like} OR u.email ILIKE ${like} OR c.phone LIKE ${like})
          AND (${input.cursor ?? null}::uuid IS NULL OR (c.created_at, c.id) < (
            SELECT created_at, id FROM client_profiles WHERE id = ${input.cursor ?? null}::uuid))
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ${input.limit + 1}`;
      return toPage(rows, input, (r) => ({
        userId: r.user_id,
        name: r.name,
        email: r.email,
        phone: shownPhone(r.phone) ?? '',
        joinedAt: r.created_at,
        stores: Number(r.stores),
        purchases: Number(r.purchases),
        spent: Number(r.spent ?? 0),
        lastPurchaseAt: r.last,
      }));
    });
  }

  getClient(user: AuthUser, userId: string) {
    return this.run(user, async (tx) => {
      const profile = await tx.clientProfile.findUnique({
        where: { userId },
        select: { phone: true, createdAt: true },
      });
      if (!profile) throw Errors.notFound('Client');
      const person = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, name: true, email: true },
      });
      const [links, purchases, totals] = await Promise.all([
        tx.storeClient.findMany({
          where: { userId },
          orderBy: { joinedAt: 'asc' },
          select: {
            joinedAt: true,
            lastVisitAt: true,
            leftAt: true,
            source: true,
            organization: { select: { id: true, name: true } },
          },
        }),
        tx.clientPurchase.findMany({
          where: { userId },
          orderBy: { lastActivityAt: 'desc' },
          take: 30,
          select: {
            id: true,
            status: true,
            total: true,
            itemCount: true,
            paidAt: true,
            lastActivityAt: true,
            organization: { select: { id: true, name: true } },
          },
        }),
        tx.$queryRaw<{ organization_id: string; n: bigint; amount: bigint | null }[]>`
          SELECT organization_id, count(*) AS n, sum(total) AS amount FROM client_purchases
          WHERE user_id = ${userId}::uuid AND status = ANY(${SOLD})
          GROUP BY organization_id`,
      ]);
      await this.log(tx, user, 'client.view', { userId });
      return {
        userId: person.id,
        name: person.name,
        email: person.email,
        phone: shownPhone(profile.phone) ?? '',
        joinedAt: profile.createdAt,
        stores: links.map((l) => {
          const t = totals.find((x) => x.organization_id === l.organization.id);
          return {
            organization: l.organization,
            source: l.source,
            joinedAt: l.joinedAt,
            lastVisitAt: l.lastVisitAt,
            leftAt: l.leftAt,
            purchases: Number(t?.n ?? 0),
            spent: Number(t?.amount ?? 0),
          };
        }),
        purchases: purchases.map((p) => ({
          id: p.id,
          store: p.organization,
          status: p.status,
          total: p.total,
          items: p.itemCount,
          paidAt: p.paidAt,
          lastActivityAt: p.lastActivityAt,
        })),
      };
    });
  }
}
