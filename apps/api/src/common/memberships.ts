import { switchOrganization, type Tx } from '../database/prisma-client';
import { type OrganizationType, Prisma } from '../generated/prisma/client';
import { Errors } from './errors';

/**
 * Decided 2026-11-24 (replaces open question 3's default of one organization per person): a person
 * may belong to several organizations, but has at most one pending or active membership in each.
 */
export async function assertNotInOrganization(
  tx: Tx,
  userId: string,
  organizationId: string,
  who: 'you' | 'they',
): Promise<void> {
  const open = await tx.membership.findFirst({
    where: { userId, organizationId, status: { in: ['pending', 'active'] } },
    select: { id: true },
  });
  if (open) throw alreadyIn(who);
}

const alreadyIn = (who: 'you' | 'they') =>
  Errors.conflict(
    'ALREADY_IN_ORGANIZATION',
    who === 'you'
      ? 'You already belong to or have applied to this organization.'
      : 'This person already belongs to or has applied to this organization.',
  );

/** A rejected applicant may re-apply after 7 days (assumed, spec section 4). */
export const REAPPLY_AFTER_DAYS = 7;

export function assertReapplyAllowed(
  lastRejectedAt: Date | null | undefined,
  now = new Date(),
): void {
  if (!lastRejectedAt) return;
  const allowedFrom = new Date(lastRejectedAt.getTime() + REAPPLY_AFTER_DAYS * 86_400_000);
  if (allowedFrom > now) {
    throw Errors.conflict(
      'REAPPLY_TOO_SOON',
      `This application was rejected. You can apply again from ${allowedFrom.toISOString().slice(0, 10)}.`,
    );
  }
}

/**
 * Creates a membership, mapping the one-open-membership-per-organization unique index to a clear
 * 409; the database index is the final guard against two requests at once.
 */
export async function createMembershipOnce<T>(
  create: () => Promise<T>,
  who: 'you' | 'they',
): Promise<T> {
  try {
    return await create();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw alreadyIn(who);
    }
    throw error;
  }
}

/**
 * Checks that every user id is an active member of the organization, returning their names.
 * Ids outside the organization are reported as not found, which reveals nothing about them.
 */
export async function activeMembers(
  tx: Tx,
  organizationId: string,
  userIds: string[],
): Promise<{ id: string; name: string; title: string | null }[]> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return [];
  const rows = await tx.membership.findMany({
    where: { organizationId, userId: { in: unique }, status: 'active' },
    select: PERSON,
  });
  if (rows.length !== unique.length) {
    const found = new Set(rows.map((r) => r.user.id));
    const missing = unique.filter((id) => !found.has(id));
    throw Errors.validation({ employeeIds: missing.map((id) => `${id} is not an active member.`) });
  }
  return rows.map(personOf);
}

/**
 * Decided 2026-11-26: who works shifts, and so appears in shift plans, timesheets, punch flags and
 * the Today on-shift list: every employee, and admins switched on in Settings.
 */
export const WORKS_SHIFTS = {
  OR: [
    { role: 'employee' as const },
    {
      role: 'admin' as const,
      worksShifts: true,
      // Decided 2026-12-26 (owner): a store's admins log no hours; its managers do.
      organization: { type: { not: 'contractor' as const } },
    },
  ],
};

/** Whether this admin also punches in and out: never in a store (decided 2026-12-26, owner). */
export function adminWorksShifts(type: OrganizationType, m: { worksShifts: boolean }): boolean {
  return m.worksShifts && type !== 'contractor';
}

/**
 * Decided 2026-12-26 (owner): the people of a store who order, receive and handle its goods: its
 * admins and its managers. Money and people notices go to admins alone.
 */
export const RUNS_STORE = {
  OR: [{ role: 'admin' as const }, { role: 'employee' as const, manager: true }],
};

/**
 * Decided 2026-11-29: inside an organization a person is shown by the name its admins gave them
 * (else their account name), with their title. Select this from a membership, then `personOf`.
 */
export const PERSON = {
  displayName: true,
  title: true,
  user: { select: { id: true, name: true } },
} as const;

export function personOf(m: {
  displayName: string | null;
  title: string | null;
  user: { id: string; name: string };
}): { id: string; name: string; title: string | null } {
  return { id: m.user.id, name: m.displayName || m.user.name, title: m.title };
}

/** People by id as the organization shows them (removed members included). */
export async function orgPeople(
  tx: Tx,
  organizationId: string,
  ids: string[],
): Promise<Map<string, { id: string; name: string; title: string | null }>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const [users, memberships] = await Promise.all([
    tx.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } }),
    tx.membership.findMany({
      where: { organizationId, userId: { in: unique } },
      select: { userId: true, displayName: true, title: true },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  // The latest membership wins (someone can leave and join again).
  const own = new Map(memberships.map((m) => [m.userId, m]));
  return new Map(
    users.map((u) => {
      const m = own.get(u.id);
      return [u.id, { id: u.id, name: m?.displayName || u.name, title: m?.title ?? null }];
    }),
  );
}

/**
 * Decided 2026-11-30: the bakery's custom product order (dragged on Products), for sorting order
 * and delivery lines the same way on both sides. Products belong to the provider, so a contractor's
 * transaction looks there briefly and returns.
 */
export async function productOrder(
  tx: Tx,
  providerId: string,
  productIds: string[],
): Promise<Map<string, number>> {
  const unique = [...new Set(productIds)];
  if (!unique.length) return new Map();
  const current = await tx.$queryRaw<
    { org: string | null }[]
  >`SELECT current_setting('app.organization_id', true) AS org`;
  const here = current[0]?.org ?? '';
  if (here !== providerId) await switchOrganization(tx, providerId);
  const rows = await tx.product.findMany({
    where: { id: { in: unique }, organizationId: providerId },
    select: { id: true, sortOrder: true },
  });
  if (here !== providerId) await switchOrganization(tx, here);
  return new Map(rows.map((r) => [r.id, r.sortOrder]));
}

/** Lines in the bakery's custom order, then by name; products no longer known go last. */
export function byProductOrder<T extends { productId: string; productName: string }>(
  lines: T[],
  order: Map<string, number>,
): T[] {
  return [...lines].sort(
    (a, b) =>
      (order.get(a.productId) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(b.productId) ?? Number.MAX_SAFE_INTEGER) ||
      a.productName.localeCompare(b.productName),
  );
}

/**
 * Decided 2026-12-26 (owner): who in a store punches without the location check. Managers work in
 * several places, so they may unless an admin switches it off; staff may only when it is on.
 */
export function startsAnywhere(
  type: OrganizationType,
  m: { role: 'admin' | 'employee'; manager: boolean; startAnywhere: boolean | null },
): boolean {
  return type === 'contractor' && m.role === 'employee' && (m.startAnywhere ?? m.manager);
}

/** Decided 2026-12-26 (owner): a manager is staff of a store with the manager mark. */
export function isManager(
  type: OrganizationType,
  m: { role: 'admin' | 'employee'; manager: boolean },
): boolean {
  return type === 'contractor' && m.role === 'employee' && m.manager;
}
