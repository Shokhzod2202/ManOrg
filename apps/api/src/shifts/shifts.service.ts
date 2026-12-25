import { translate } from '../common/i18n';
import { HttpStatus, Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { AppError, Errors } from '../common/errors';
import {
  activeMembers,
  orgPeople,
  PERSON,
  personOf,
  startsAnywhere,
  WORKS_SHIFTS,
} from '../common/memberships';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { addDays, hhmmToTime, localDate, timeToHhmm } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { NotificationsService } from '../notifications/notifications.service';
import { type Tx } from '../database/prisma-client';
import { employeeColorIndex } from './colors';
import {
  type AddPunchInput,
  type ChangeRequestInput,
  type DecisionInput,
  type EditPunchInput,
  type PunchInput,
  type RangeInput,
  type SetShiftsInput,
} from './shifts.schemas';
import {
  allowedActions,
  buildSessions,
  type PunchEventLike,
  type Session,
  workedMinutes,
} from './timesheet';
import { type OrgClock, plannedFor, TimesheetService } from './timesheet.service';

@Injectable()
export class ShiftsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly timesheet: TimesheetService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------- SHF-1 weekly plans

  /** Everyone's plan for readers of all shifts; otherwise only the caller's own. */
  listPlans(user: AuthUser, org: OrgContext, employeeId?: string) {
    const all = orgCan(org, 'shifts.read');
    if (employeeId && employeeId !== user.userId && !all) throw Errors.forbidden();
    const ids = employeeId ? [employeeId] : all ? undefined : [user.userId];
    return this.db.run(dbContext(user, org), async (tx) => {
      const members = await this.members(tx, org, ids);
      const shifts = await tx.shift.findMany({
        where: { organizationId: org.organizationId, employeeId: { in: members.map((m) => m.id) } },
        orderBy: { weekday: 'asc' },
      });
      return {
        items: members.map((m) => ({
          employee: m,
          days: shifts.filter((s) => s.employeeId === m.id).map(presentDay),
        })),
        nextCursor: null,
      };
    });
  }

  setPlan(user: AuthUser, org: OrgContext, input: SetShiftsInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      await activeMembers(tx, org.organizationId, [input.employeeId]);
      const before = await tx.shift.findMany({
        where: { organizationId: org.organizationId, employeeId: input.employeeId },
        orderBy: { weekday: 'asc' },
      });
      await tx.shift.deleteMany({
        where: { organizationId: org.organizationId, employeeId: input.employeeId },
      });
      if (input.days.length > 0) {
        await tx.shift.createMany({
          data: input.days.map((d) => ({
            organizationId: org.organizationId,
            employeeId: input.employeeId,
            weekday: d.weekday,
            startTime: hhmmToTime(d.startTime),
            endTime: hhmmToTime(d.endTime),
          })),
        });
      }
      const after = await tx.shift.findMany({
        where: { organizationId: org.organizationId, employeeId: input.employeeId },
        orderBy: { weekday: 'asc' },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'shift.plan_set',
        entity: 'user',
        entityId: input.employeeId,
        before: { days: before.map(presentDay) },
        after: { days: after.map(presentDay) },
      });
      return { employeeId: input.employeeId, days: after.map(presentDay) };
    });
  }

  // ---------------------------------------------------------------- SHF-3 punch card

  card(user: AuthUser, org: OrgContext) {
    return this.db.run(dbContext(user, org), (tx) => this.cardFor(tx, org, user.userId));
  }

  /**
   * Records a punch at the server's time (CLAUDE.md rule 3). A repeated request with the same
   * Idempotency-Key returns the card without recording a second punch.
   */
  punch(user: AuthUser, org: OrgContext, input: PunchInput, idempotencyKey?: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      if (idempotencyKey) {
        const seen = await tx.punchEvent.findFirst({
          where: { organizationId: org.organizationId, employeeId: user.userId, idempotencyKey },
          select: { id: true },
        });
        if (seen) return this.cardFor(tx, org, user.userId);
      }
      const now = new Date();
      const sessions = buildSessions(await this.recentEvents(tx, org, user.userId, now), now);
      if (!allowedActions(sessions).includes(input.action)) {
        throw Errors.conflict('PUNCH_NOT_ALLOWED', punchMessage(input.action));
      }
      // Decided 2026-11-29: End shift without the day's output logged pauses the shift instead,
      // and the app asks for the output; once it is logged, End shift ends it.
      let action = input.action;
      let endRefused: { reason: 'OUTPUT_NEEDED'; shiftDate: string } | null = null;
      if (action === 'end') {
        const open = sessions.at(-1)!;
        const shiftDate = localDate((await this.clock(tx, org)).timezone, open.startedAt);
        if (await this.outputMissing(tx, org, user.userId, shiftDate)) {
          endRefused = { reason: 'OUTPUT_NEEDED', shiftDate };
          if (open.status === 'paused') {
            // Already on a break: that pause now waits for the output too (decided 2026-12-03).
            const last = open.events.at(-1);
            if (last && !last.endRequested)
              await tx.punchEvent.updateMany({
                where: { id: last.id, organizationId: org.organizationId },
                data: { endRequested: true },
              });
            return { ...(await this.cardFor(tx, org, user.userId)), endRefused };
          }
          action = 'pause';
        }
      }
      const where = await this.whereIs(tx, org, user.userId, action, input.location);
      const event = await tx.punchEvent.create({
        data: {
          organizationId: org.organizationId,
          employeeId: user.userId,
          eventType: action === 'resume' ? 'start' : action,
          source: 'self',
          idempotencyKey: idempotencyKey ?? null,
          outsideBakery: where.outside,
          distanceM: where.distanceM,
          endRequested: endRefused !== null,
        },
      });
      // Decided 2026-11-29: admins are told about a punch pressed away from the bakery.
      if (where.outside) {
        const [person, clock] = await Promise.all([
          orgPeople(tx, org.organizationId, [user.userId]),
          this.clock(tx, org),
        ]);
        await this.notifications.notify(tx, {
          organizationId: org.organizationId,
          userIds: (await this.notifications.admins(tx, org.organizationId)).filter(
            (id) => id !== user.userId,
          ),
          type: 'punch.outside',
          payload: {
            eventId: event.id,
            name: person.get(user.userId)?.name ?? '',
            action,
            distanceM: where.distanceM,
            date: localDate(clock.timezone, event.occurredAt),
            time: event.occurredAt.toISOString(),
          },
        });
      }
      return { ...(await this.cardFor(tx, org, user.userId)), endRefused };
    });
  }

  /**
   * Decided 2026-11-29: whether End shift must wait for the day's output: an employee (since
   * 2026-12-02 with or without products) with nothing saved for the day the shift started (their own lines, a teammate's team
   * line with them, or a saved day even with nothing made).
   */
  private async outputMissing(tx: Tx, org: OrgContext, employeeId: string, shiftDate: string) {
    // Decided 2026-12-02: every employee, with products or not ("I made nothing" counts);
    // admins who work shifts do not log their own output.
    if (org.actor !== 'employee') return false;
    // Decided 2026-12-06: stores and distributors have no bakery output, so it is never missing.
    if (org.organizationType !== 'provider') return false;
    const workDate = new Date(`${shiftDate}T00:00:00Z`);
    const [log, lines] = await Promise.all([
      tx.dailyLog.count({ where: { organizationId: org.organizationId, employeeId, workDate } }),
      tx.outputEntry.count({
        where: {
          organizationId: org.organizationId,
          workDate,
          OR: [{ employeeId }, { teamMemberIds: { has: employeeId } }],
        },
      }),
    ]);
    return log === 0 && lines === 0;
  }

  private async cardFor(tx: Tx, org: OrgContext, employeeId: string) {
    const now = new Date();
    const clock = await this.clock(tx, org);
    const sessions = buildSessions(await this.recentEvents(tx, org, employeeId, now), now);
    const open = sessions.at(-1)?.status === 'ended' ? undefined : sessions.at(-1);
    const today = localDate(clock.timezone, now);
    const template = await tx.shift.findFirst({
      where: {
        organizationId: org.organizationId,
        employeeId,
        weekday: new Date(`${today}T00:00:00Z`).getUTCDay(),
      },
    });
    const plan = plannedFor(today, template ?? undefined, clock.timezone);
    const place = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { punchNeedsLocation: true, latitude: true, geofenceRadiusM: true },
    });
    const needsLocation =
      place.punchNeedsLocation &&
      place.latitude !== null &&
      !(await this.anywhere(tx, org, employeeId));
    return {
      serverTime: now,
      // Decided 2026-11-29: the app sends the phone's position with every punch button.
      startNeedsLocation: needsLocation,
      needsLocation,
      startRadiusM: place.geofenceRadiusM,
      outsideNotice: await this.outsideNotice(tx, org, employeeId, sessions, clock.timezone),
      // Decided 2026-11-29: End shift will pause and ask for the output first.
      endNeedsOutput: open
        ? await this.outputMissing(tx, org, employeeId, localDate(clock.timezone, open.startedAt))
        : false,
      openShiftDate: open ? localDate(clock.timezone, open.startedAt) : null,
      // Decided 2026-12-03: paused by End shift for the output; Output offers "Save output and
      // end shift" (and "End shift now" once the output is saved).
      endRequested: open?.status === 'paused' && open.events.at(-1)?.endRequested === true,
      outputDate: outputDateFor(sessions, clock.timezone, today),
      status: open?.status ?? 'off',
      allowedActions: allowedActions(sessions),
      current: open
        ? {
            startedAt: open.startedAt,
            workedMinutes: workedMinutes(open, now),
            events: open.events.map((e) => ({
              id: e.id,
              eventType: e.eventType,
              occurredAt: e.occurredAt,
            })),
          }
        : null,
      todayPlan: plan
        ? {
            startDate: plan.startDate,
            endDate: plan.endDate,
            startTime: plan.startTime,
            endTime: plan.endTime,
          }
        : null,
    };
  }

  /**
   * Spec section 9: the phone calls this when it enters the bakery's geofence. No location is
   * sent or stored. The answer says whether to show "You came to work. Start shift"; it never
   * punches (CLAUDE.md rule 6).
   */
  arrival(user: AuthUser, org: OrgContext, now = new Date()) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const o = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: {
          timezone: true,
          latitude: true,
          longitude: true,
          arrivalPromptEnabled: true,
          arrivalWindowBeforeMin: true,
          arrivalWindowAfterMin: true,
        },
      });
      const no = (reason: string) => ({ prompt: false, reason, message: null, plannedStart: null });
      if (!o.arrivalPromptEnabled || o.latitude === null || o.longitude === null)
        return no('off_for_organization');
      const me = await tx.user.findUniqueOrThrow({
        where: { id: user.userId },
        select: { preferences: true, locale: true },
      });
      if ((me.preferences as { arrivalPrompt?: boolean } | null)?.arrivalPrompt === false)
        return no('off_for_employee');
      const sessions = buildSessions(await this.recentEvents(tx, org, user.userId, now), now);
      const last = sessions.at(-1);
      if (last && last.status !== 'ended') return no('already_on_shift');
      // Yesterday, today and tomorrow: a window may cross midnight.
      const today = localDate(o.timezone, now);
      const templates = await tx.shift.findMany({
        where: { organizationId: org.organizationId, employeeId: user.userId },
      });
      for (const date of [addDays(today, -1), today, addDays(today, 1)]) {
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
        const plan = plannedFor(
          date,
          templates.find((t) => t.weekday === weekday),
          o.timezone,
        );
        if (!plan) continue;
        const from = plan.plannedStart.getTime() - o.arrivalWindowBeforeMin * 60_000;
        const to = plan.plannedStart.getTime() + o.arrivalWindowAfterMin * 60_000;
        if (now.getTime() >= from && now.getTime() <= to) {
          return {
            prompt: true,
            reason: 'planned_shift',
            message: translate('You came to work. Start shift', me.locale),
            plannedStart: plan.plannedStart,
          };
        }
      }
      return no('no_shift_now');
    });
  }

  /**
   * Spec section 9: "Punch difference flagged red" goes to the admins, in-app only. Runs as a
   * scheduled job over today and yesterday; each employee, day and kind of flag is sent once.
   */
  async notifyFlags(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({
        select: { id: true, timezone: true, punchToleranceMin: true },
      }),
    );
    let sent = 0;
    for (const o of orgs) {
      const clock = { timezone: o.timezone, punchToleranceMin: o.punchToleranceMin };
      sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const members = await tx.membership.findMany({
          where: { organizationId: o.id, status: 'active', ...WORKS_SHIFTS },
          select: { userId: true, ...PERSON },
        });
        if (!members.length) return 0;
        const today = localDate(clock.timezone, now);
        const days = await this.timesheet.days(
          tx,
          o.id,
          clock,
          members.map((m) => m.userId),
          addDays(today, -1),
          today,
          now,
        );
        const admins = await this.notifications.admins(tx, o.id);
        let count = 0;
        for (const m of members) {
          for (const d of days.get(m.userId) ?? []) {
            for (const f of d.flags) {
              await this.notifications.notify(tx, {
                organizationId: o.id,
                userIds: admins,
                type: 'punch.flagged',
                payload: {
                  employeeId: m.userId,
                  name: personOf(m).name,
                  date: d.date,
                  code: f.code,
                  message: f.message,
                },
                dedupeKey: `punch.flagged:${m.userId}:${d.date}:${f.code}`,
              });
              count += 1;
            }
          }
        }
        return count;
      });
    }
    return sent;
  }

  private recentEvents(tx: Tx, org: OrgContext, employeeId: string, now: Date) {
    return tx.punchEvent.findMany({
      where: {
        organizationId: org.organizationId,
        employeeId,
        occurredAt: { gte: new Date(now.getTime() - 3 * 86_400_000) },
      },
      orderBy: { occurredAt: 'asc' },
    });
  }

  // ---------------------------------------------------------------- timesheets and dashboards

  /** Punch history with the plan and red flags; an employee may read only their own (403). */
  history(user: AuthUser, org: OrgContext, input: RangeInput) {
    const employeeId = input.employee_id ?? user.userId;
    if (employeeId !== user.userId && !orgCan(org, 'punch.edit')) throw Errors.forbidden();
    return this.db.run(dbContext(user, org), async (tx) => {
      const [member] = await this.members(tx, org, [employeeId], user.userId, input.from);
      if (!member) {
        // An admin who does not work shifts has no punches (decided 2026-11-26).
        const me = await tx.user.findUniqueOrThrow({
          where: { id: user.userId },
          select: { id: true, name: true },
        });
        return { employee: me, days: [] };
      }
      const days = await this.timesheet.days(
        tx,
        org.organizationId,
        await this.clock(tx, org),
        [employeeId],
        input.from,
        input.to,
      );
      const list = days.get(employeeId) ?? [];
      // Decided 2026-12-01: admins see which punches an admin added (those can be deleted).
      if (orgCan(org, 'punch.edit')) {
        const ids = list.flatMap((d) => d.sessions.flatMap((x) => x.events.map((e) => e.id)));
        const added = new Set(
          ids.length
            ? (
                await tx.auditLog.findMany({
                  where: {
                    organizationId: org.organizationId,
                    action: 'punch.add',
                    entityId: { in: ids },
                  },
                  select: { entityId: true },
                })
              ).map((x) => x.entityId)
            : [],
        );
        for (const d of list)
          for (const x of d.sessions)
            for (const e of x.events)
              (e as { addedByAdmin?: boolean }).addedByAdmin = added.has(e.id);
      }
      return { employee: member, days: list };
    });
  }

  /** SHF-2, SHF-7, SHF-8: every member's plan, punches and flags for a calendar range. */
  dashboard(user: AuthUser, org: OrgContext, input: RangeInput, onlySelf: boolean) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const members = await this.members(
        tx,
        org,
        onlySelf ? [user.userId] : input.employee_id ? [input.employee_id] : undefined,
        user.userId,
        input.from,
      );
      const clock = await this.clock(tx, org);
      const days = await this.timesheet.days(
        tx,
        org.organizationId,
        clock,
        members.map((m) => m.id),
        input.from,
        input.to,
      );
      const removed = await this.removedOn(
        tx,
        org,
        clock.timezone,
        members.map((m) => m.id),
      );
      return {
        from: input.from,
        to: input.to,
        employees: members
          .map((m) => {
            const on = removed.get(m.id) ?? null;
            return {
              employee: m,
              color: employeeColorIndex(m.id),
              // Decided 2026-11-28: a removed person shows up to the day they were removed.
              removedOn: on,
              days: (days.get(m.id) ?? []).filter((d) => !on || d.date <= on),
            };
          })
          // Decided 2026-11-30: a removed person is listed only in a range where they punched,
          // so their hours stay visible in the weeks they worked and nowhere else.
          .filter((e) => !e.removedOn || e.days.some((d) => d.sessions.length > 0)),
      };
    });
  }

  // ---------------------------------------------------------------- SHF-4 admin edits

  editPunch(user: AuthUser, org: OrgContext, id: string, version: number, input: EditPunchInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.punchEvent.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Punch');
      if (before.version !== version) throw Errors.versionConflict();
      notInFuture(input.occurredAt);
      const result = await tx.punchEvent.updateMany({
        where: { id, version },
        data: {
          occurredAt: new Date(input.occurredAt),
          source: 'admin',
          version: { increment: 1 },
        },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      const after = await tx.punchEvent.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'punch.edit',
        entity: 'punch_event',
        entityId: id,
        before,
        after,
      });
      return presentEvent(after);
    });
  }

  /**
   * Decided 2026-12-01: an admin removes a punch an admin added by mistake (e.g. a time in the
   * future). Punches the person made, or ones only corrected by an admin, are corrected, never
   * removed. The whole punch is kept in the audit log.
   */
  deletePunch(user: AuthUser, org: OrgContext, id: string, version: number) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.punchEvent.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!before) throw Errors.notFound('Punch');
      if (before.version !== version) throw Errors.versionConflict();
      const added = await tx.auditLog.count({
        where: { organizationId: org.organizationId, entityId: id, action: 'punch.add' },
      });
      if (!added) {
        throw Errors.conflict(
          'PUNCH_NOT_ADDED_BY_ADMIN',
          'Only punches an admin added can be deleted. Correct the time of this one instead.',
        );
      }
      const result = await tx.punchEvent.deleteMany({ where: { id, version } });
      if (result.count !== 1) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'punch.delete',
        entity: 'punch_event',
        entityId: id,
        before,
      });
    });
  }

  addPunch(user: AuthUser, org: OrgContext, input: AddPunchInput) {
    notInFuture(input.occurredAt);
    return this.db.run(dbContext(user, org), async (tx) => {
      await activeMembers(tx, org.organizationId, [input.employeeId]);
      const event = await tx.punchEvent.create({
        data: {
          organizationId: org.organizationId,
          employeeId: input.employeeId,
          eventType: input.eventType,
          occurredAt: new Date(input.occurredAt),
          source: 'admin',
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'punch.add',
        entity: 'punch_event',
        entityId: event.id,
        after: event,
      });
      return presentEvent(event);
    });
  }

  // ---------------------------------------------------------------- SHF-5 change requests

  requestChange(user: AuthUser, org: OrgContext, input: ChangeRequestInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const request = await tx.punchChangeRequest.create({
        data: {
          organizationId: org.organizationId,
          employeeId: user.userId,
          shiftDate: new Date(`${input.shiftDate}T00:00:00Z`),
          requestedStart: new Date(input.requestedStart),
          requestedEnd: new Date(input.requestedEnd),
          reason: input.reason,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'punch_change_request.create',
        entity: 'punch_change_request',
        entityId: request.id,
        after: request,
      });
      return this.presentRequest(tx, org, request.id);
    });
  }

  /** Admins see everyone's requests; an employee sees their own. */
  listRequests(user: AuthUser, org: OrgContext, status: 'pending' | 'approved' | 'rejected') {
    const all = orgCan(org, 'punch.edit');
    return this.db.run(dbContext(user, org), async (tx) => {
      const rows = await tx.punchChangeRequest.findMany({
        where: {
          organizationId: org.organizationId,
          status,
          ...(all ? {} : { employeeId: user.userId }),
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      return {
        items: await Promise.all(rows.map((r) => this.presentRequest(tx, org, r.id))),
        nextCursor: null,
      };
    });
  }

  /**
   * The admin approves or rejects. Approval sets that shift's first start and last end to the
   * requested times (adding them if missing) and audits every changed punch.
   */
  decide(user: AuthUser, org: OrgContext, id: string, input: DecisionInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const request = await tx.punchChangeRequest.findFirst({
        where: { id, organizationId: org.organizationId },
      });
      if (!request) throw Errors.notFound('Change request');
      if (request.status !== 'pending')
        throw Errors.conflict('NOT_PENDING', 'This request has already been decided.');
      const decided = await tx.punchChangeRequest.updateMany({
        where: { id, status: 'pending' },
        data: {
          status: input.decision === 'approve' ? 'approved' : 'rejected',
          decidedById: user.userId,
          decidedAt: new Date(),
        },
      });
      if (decided.count !== 1)
        throw Errors.conflict('NOT_PENDING', 'This request has already been decided.');
      if (input.decision === 'approve') await this.applyRequest(tx, user, org, request);
      const after = await tx.punchChangeRequest.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: `punch_change_request.${input.decision}`,
        entity: 'punch_change_request',
        entityId: id,
        before: request,
        after,
      });
      // Spec section 9: the employee hears the decision (push and in-app).
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: [request.employeeId],
        type: 'punch.change_decided',
        payload: {
          requestId: id,
          byId: user.userId,
          decision: input.decision,
          shiftDate: request.shiftDate.toISOString().slice(0, 10),
        },
      });
      return this.presentRequest(tx, org, id);
    });
  }

  private async applyRequest(
    tx: Tx,
    user: AuthUser,
    org: OrgContext,
    request: {
      employeeId: string;
      shiftDate: Date;
      requestedStart: Date | null;
      requestedEnd: Date | null;
    },
  ) {
    const clock = await this.clock(tx, org);
    const date = request.shiftDate.toISOString().slice(0, 10);
    const days = await this.timesheet.days(
      tx,
      org.organizationId,
      clock,
      [request.employeeId],
      date,
      date,
    );
    const sessions = days.get(request.employeeId)?.[0]?.sessions ?? [];
    const events = sessions.flatMap((s) => s.events);
    const firstStart = events.find((e) => e.eventType === 'start');
    const lastEnd = [...events].reverse().find((e) => e.eventType === 'end');
    const set = async (
      event: { id: string } | undefined,
      type: 'start' | 'end',
      at: Date | null,
    ) => {
      if (!at) return;
      if (event) {
        const before = await tx.punchEvent.findUniqueOrThrow({ where: { id: event.id } });
        const after = await tx.punchEvent.update({
          where: { id: event.id },
          data: { occurredAt: at, source: 'admin', version: { increment: 1 } },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'punch.edit',
          entity: 'punch_event',
          entityId: event.id,
          before,
          after,
        });
      } else {
        const created = await tx.punchEvent.create({
          data: {
            organizationId: org.organizationId,
            employeeId: request.employeeId,
            eventType: type,
            occurredAt: at,
            source: 'admin',
          },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'punch.add',
          entity: 'punch_event',
          entityId: created.id,
          after: created,
        });
      }
    };
    await set(firstStart, 'start', request.requestedStart);
    await set(lastEnd, 'end', request.requestedEnd);
  }

  private async presentRequest(tx: Tx, org: OrgContext, id: string) {
    const r = await tx.punchChangeRequest.findUniqueOrThrow({ where: { id } });
    const clock = await this.clock(tx, org);
    const date = r.shiftDate.toISOString().slice(0, 10);
    const original = (
      await this.timesheet.days(tx, org.organizationId, clock, [r.employeeId], date, date)
    ).get(r.employeeId)?.[0];
    const person = (await orgPeople(tx, org.organizationId, [r.employeeId])).get(r.employeeId);
    const employee = person ? { id: person.id, name: person.name } : null;
    const first = original?.sessions[0];
    const last = original?.sessions.at(-1);
    return {
      id: r.id,
      employee,
      shiftDate: date,
      original: { start: first?.startedAt ?? null, end: last?.endedAt ?? null },
      requested: { start: r.requestedStart, end: r.requestedEnd },
      reason: r.reason,
      status: r.status,
      decidedAt: r.decidedAt,
      createdAt: r.createdAt,
    };
  }

  // ---------------------------------------------------------------- helpers

  /**
   * Decided 2026-12-26 (owner): a store's managers work in several places, so a person an admin
   * lets start anywhere is not asked for a location, flagged or announced.
   */
  private async anywhere(tx: Tx, org: OrgContext, employeeId: string): Promise<boolean> {
    if (org.organizationType !== 'contractor') return false;
    const m = await tx.membership.findFirst({
      where: { organizationId: org.organizationId, userId: employeeId, status: 'active' },
      select: { role: true, manager: true, startAnywhere: true },
    });
    return m !== null && startsAnywhere(org.organizationType, m);
  }

  /**
   * Decided 2026-11-29: where the person is when they press a punch button, if the organization
   * asks for it. Start shift away from the bakery is refused; pause, resume and end are kept and
   * marked outside the bakery (no position counts as outside). The phone's reported accuracy is
   * allowed for, up to 50 m, so a weak signal indoors does not lock people out. Only whether it
   * was outside and the distance are kept, never the position.
   */
  private async whereIs(
    tx: Tx,
    org: OrgContext,
    employeeId: string,
    action: PunchInput['action'],
    at: { latitude: number; longitude: number; accuracy?: number } | undefined,
  ): Promise<{ outside: boolean; distanceM: number | null }> {
    const o = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { punchNeedsLocation: true, latitude: true, longitude: true, geofenceRadiusM: true },
    });
    if (!o.punchNeedsLocation || o.latitude === null || o.longitude === null)
      return { outside: false, distanceM: null };
    if (await this.anywhere(tx, org, employeeId)) return { outside: false, distanceM: null };
    const distance = at
      ? Math.round(
          metresBetween({ latitude: Number(o.latitude), longitude: Number(o.longitude) }, at),
        )
      : null;
    const outside =
      distance === null || distance - Math.min(at?.accuracy ?? 0, 50) > o.geofenceRadiusM;
    if (outside && action === 'start') {
      if (distance === null) {
        throw Errors.unprocessable(
          'LOCATION_NEEDED',
          'Allow this device to share its location to start your shift at the bakery.',
        );
      }
      // The numbers also go in `fields`, so the app can say it in the person's language.
      throw new AppError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'TOO_FAR_FROM_BAKERY',
        `You are about ${distance} m from the bakery. Start your shift within ${o.geofenceRadiusM} m of it.`,
        { distanceM: [String(distance)], radiusM: [String(o.geofenceRadiusM)] },
      );
    }
    return { outside, distanceM: distance };
  }

  /**
   * Decided 2026-11-29: the person's latest punch pressed away from the bakery, until they ask for
   * a correction of that day, so the card can offer "Forgot to end shift?".
   */
  private async outsideNotice(
    tx: Tx,
    org: OrgContext,
    employeeId: string,
    sessions: ReturnType<typeof buildSessions>,
    timezone: string,
  ) {
    let found: { session: (typeof sessions)[number]; event: PunchEventLike } | null = null;
    for (const session of sessions)
      for (const event of session.events)
        if ((event as { outsideBakery?: boolean }).outsideBakery) found = { session, event };
    if (!found) return null;
    const shiftDate = localDate(timezone, found.session.startedAt);
    const asked = await tx.punchChangeRequest.findFirst({
      where: {
        organizationId: org.organizationId,
        employeeId,
        shiftDate: new Date(`${shiftDate}T00:00:00Z`),
        createdAt: { gte: found.event.occurredAt },
      },
      select: { id: true },
    });
    if (asked) return null;
    const first = found.session.events[0];
    const action =
      found.event.eventType === 'start'
        ? found.event.id === first?.id
          ? 'start'
          : 'resume'
        : found.event.eventType;
    return {
      action,
      occurredAt: found.event.occurredAt,
      distanceM: (found.event as { distanceM?: number | null }).distanceM ?? null,
      shiftDate,
      startedAt: found.session.startedAt,
    };
  }

  private async clock(tx: Tx, org: OrgContext): Promise<OrgClock> {
    return tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { timezone: true, punchToleranceMin: true },
    });
  }

  /** Active members (all, or the given ids), by name. Unknown ids answer 404. */
  /**
   * Active members who work shifts (all, or the given ids). With `since` (a date), people removed
   * on or after it are included too, so their earlier days stay visible (decided 2026-11-28).
   */
  private async members(tx: Tx, org: OrgContext, ids?: string[], selfId?: string, since?: string) {
    const rows = await tx.membership.findMany({
      where: {
        organizationId: org.organizationId,
        AND: [
          WORKS_SHIFTS,
          since
            ? {
                OR: [
                  { status: 'active' as const },
                  // A day early: the removal time is UTC, the dates are the organization's.
                  {
                    status: 'removed' as const,
                    removedAt: { gte: new Date(`${addDays(since, -1)}T00:00:00Z`) },
                  },
                ],
              }
            : { status: 'active' as const },
        ],
        ...(ids ? { userId: { in: ids } } : {}),
      },
      select: PERSON,
      orderBy: { createdAt: 'asc' },
    });
    // An admin who does not work shifts asks about themselves: nothing to show, not an error.
    const found = new Set(rows.map((r) => r.user.id));
    const missing = [...new Set(ids ?? [])].filter((id) => !found.has(id));
    if (missing.some((id) => !(org.role === 'admin' && id === selfId))) {
      throw Errors.notFound('Employee');
    }
    return rows.map(personOf);
  }

  /** The local date each removed person in the list was removed on. */
  private async removedOn(tx: Tx, org: OrgContext, timezone: string, ids: string[]) {
    const rows = await tx.membership.findMany({
      where: { organizationId: org.organizationId, status: 'removed', userId: { in: ids } },
      select: { userId: true, removedAt: true },
      orderBy: { removedAt: 'desc' },
    });
    const out = new Map<string, string>();
    for (const r of rows) {
      if (r.removedAt && !out.has(r.userId)) out.set(r.userId, localDate(timezone, r.removedAt));
    }
    return out;
  }
}

function presentDay(s: { weekday: number; startTime: Date; endTime: Date }) {
  const startTime = timeToHhmm(s.startTime);
  const endTime = timeToHhmm(s.endTime);
  return { weekday: s.weekday, startTime, endTime, endsNextDay: endTime <= startTime };
}

function presentEvent(e: {
  id: string;
  employeeId: string;
  eventType: string;
  occurredAt: Date;
  source: string;
  version: number;
}) {
  return {
    id: e.id,
    employeeId: e.employeeId,
    eventType: e.eventType,
    occurredAt: e.occurredAt,
    source: e.source,
    version: e.version,
  };
}

function punchMessage(action: string): string {
  return (
    {
      start: 'A shift is already running; pause or end it first.',
      pause: 'Start your shift before pausing.',
      resume: 'There is no paused shift to resume.',
      end: 'There is no running shift to end.',
    }[action] ?? 'Not allowed now.'
  );
}

/** Reads the organization pool when a job runs without a signed-in person. */
const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';

/** Great-circle distance in metres (haversine). */
export function metresBetween(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Decided 2026-11-29: the day output from the person's shift counts on. Output belongs to the day
 * the shift started, so a night shift that started yesterday (still open, or ended today with no
 * shift started since) logs on yesterday; otherwise today.
 */
export function outputDateFor(sessions: Session[], timezone: string, today: string): string {
  const last = sessions.at(-1);
  if (!last) return today;
  const started = localDate(timezone, last.startedAt);
  // Employees may log today or yesterday only; an older forgotten shift does not move it.
  if (started !== addDays(today, -1)) return today;
  if (last.status !== 'ended') return started;
  const ended = last.endedAt ? localDate(timezone, last.endedAt) : started;
  return ended === today ? started : today;
}

/** Decided 2026-12-01: an admin cannot put a punch in the future (a minute of leeway). */
function notInFuture(occurredAt: string) {
  if (Date.parse(occurredAt) > Date.now() + 60_000) {
    throw Errors.unprocessable('PUNCH_IN_FUTURE', 'A punch cannot be in the future.');
  }
}
