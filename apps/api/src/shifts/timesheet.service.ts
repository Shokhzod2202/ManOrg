import { Injectable } from '@nestjs/common';
import { type Tx } from '../database/prisma-client';
import {
  addDays,
  dateRange,
  localDate,
  timeToHhmm,
  weekdayOfDate,
  zonedToUtc,
} from '../common/time';
import {
  buildSessions,
  flagsFor,
  NO_OUTPUT_SINCE,
  outsideFlags,
  type PlannedShift,
  type PunchEventLike,
  type Session,
  workedMinutes,
} from './timesheet';

export interface OrgClock {
  timezone: string;
  punchToleranceMin: number;
}

type Template = { employeeId: string; weekday: number; startTime: Date; endTime: Date };

export function plannedFor(
  date: string,
  template: Template | undefined,
  tz: string,
): PlannedShift | null {
  if (!template) return null;
  const startTime = timeToHhmm(template.startTime);
  const endTime = timeToHhmm(template.endTime);
  const endDate = endTime > startTime ? date : addDays(date, 1);
  return {
    startDate: date,
    endDate,
    startTime,
    endTime,
    plannedStart: zonedToUtc(date, startTime, tz),
    plannedEnd: zonedToUtc(endDate, endTime, tz),
  };
}

function presentSession(s: Session, now: Date) {
  return {
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    status: s.status,
    workedMinutes: workedMinutes(s, now),
    events: s.events.map((e) => ({
      id: e.id,
      eventType: e.eventType,
      occurredAt: e.occurredAt,
      ...(e.source ? { source: e.source } : {}),
      ...(e.version !== undefined ? { version: e.version } : {}),
      ...(e.outsideBakery ? { outsideBakery: true, distanceM: e.distanceM ?? null } : {}),
    })),
  };
}

/** Plans, punches and red flags per employee per day (SHF-2, SHF-6, SHF-7). */
@Injectable()
export class TimesheetService {
  async days(
    tx: Tx,
    organizationId: string,
    clock: OrgClock,
    employeeIds: string[],
    from: string,
    to: string,
    now = new Date(),
  ) {
    const tz = clock.timezone;
    const [templates, events, employeesOnly, logs, lines] = await Promise.all([
      tx.shift.findMany({ where: { organizationId, employeeId: { in: employeeIds } } }),
      tx.punchEvent.findMany({
        where: {
          organizationId,
          employeeId: { in: employeeIds },
          occurredAt: {
            gte: zonedToUtc(addDays(from, -1), '00:00', tz),
            lt: zonedToUtc(addDays(to, 2), '00:00', tz),
          },
        },
        orderBy: { occurredAt: 'asc' },
      }),
      // Decided 2026-12-02: whether each day has output, for the "ended without output" flag
      // (employees only; admins do not log their own output).
      tx.membership.findMany({
        where: { organizationId, userId: { in: employeeIds }, role: 'employee' },
        select: { userId: true },
      }),
      tx.dailyLog.findMany({
        where: {
          organizationId,
          employeeId: { in: employeeIds },
          workDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) },
        },
        select: { employeeId: true, workDate: true },
      }),
      tx.outputEntry.findMany({
        where: {
          organizationId,
          workDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) },
        },
        select: { employeeId: true, teamMemberIds: true, workDate: true },
      }),
    ]);
    const logged = new Set<string>();
    for (const l of logs) logged.add(`${l.employeeId}:${l.workDate.toISOString().slice(0, 10)}`);
    for (const l of lines) {
      const d = l.workDate.toISOString().slice(0, 10);
      logged.add(`${l.employeeId}:${d}`);
      for (const m of l.teamMemberIds) logged.add(`${m}:${d}`);
    }
    const isEmployee = new Set(employeesOnly.map((m) => m.userId));
    const result = new Map<string, ReturnType<typeof this.day>[]>();
    for (const employeeId of employeeIds) {
      const own = events.filter((e) => e.employeeId === employeeId) as (PunchEventLike & {
        employeeId: string;
      })[];
      const sessions = buildSessions(own, now);
      const byDate = new Map<string, Session[]>();
      for (const s of sessions) {
        const d = localDate(tz, s.startedAt);
        byDate.set(d, [...(byDate.get(d) ?? []), s]);
      }
      const plan = templates.filter((t) => t.employeeId === employeeId);
      result.set(
        employeeId,
        dateRange(from, to).map((date) =>
          this.day(
            date,
            plannedFor(
              date,
              plan.find((t) => t.weekday === weekdayOfDate(date)),
              tz,
            ),
            byDate.get(date) ?? [],
            clock,
            now,
            isEmployee.has(employeeId) && !logged.has(`${employeeId}:${date}`),
          ),
        ),
      );
    }
    return result;
  }

  private day(
    date: string,
    plan: PlannedShift | null,
    sessions: Session[],
    clock: OrgClock,
    now: Date,
    noOutput = false,
  ) {
    // Several shifts on one day are compared with the plan as one: first start to last end.
    const first = sessions[0];
    const last = sessions.at(-1);
    const merged: Session | null =
      first && last
        ? {
            ...last,
            startedAt: first.startedAt,
            intervals: sessions.flatMap((s) => s.intervals),
            events: sessions.flatMap((s) => s.events),
          }
        : null;
    return {
      date,
      planned: plan
        ? {
            startDate: plan.startDate,
            endDate: plan.endDate,
            startTime: plan.startTime,
            endTime: plan.endTime,
            start: plan.plannedStart,
            end: plan.plannedEnd,
          }
        : null,
      sessions: sessions.map((s) => presentSession(s, now)),
      workedMinutes: sessions.reduce((sum, s) => sum + workedMinutes(s, now), 0),
      flags: [
        ...flagsFor(plan, merged, clock.punchToleranceMin, now),
        ...outsideFlags(sessions),
        // Decided 2026-12-02: a shift that ended (e.g. a long pause that counts as ended) with no
        // output logged for its day.
        ...(noOutput &&
        date >= NO_OUTPUT_SINCE &&
        sessions.length &&
        sessions.every((s) => s.status === 'ended')
          ? [{ code: 'NO_OUTPUT' as const, message: 'Ended without logging output.' }]
          : []),
      ],
    };
  }
}
