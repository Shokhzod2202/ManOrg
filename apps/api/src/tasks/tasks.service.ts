import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { actorFor, AuditService } from '../audit/audit.service';
import { Errors } from '../common/errors';
import { activeMembers, orgPeople } from '../common/memberships';
import { type AuthUser, dbContext, orgCan, type OrgContext } from '../common/request-context';
import { addDays, localDate, zonedToUtc } from '../common/time';
import { DatabaseService } from '../database/database.service';
import { type Prisma } from '../generated/prisma/client';
import { type Tx } from '../database/prisma-client';
import { NotificationsService } from '../notifications/notifications.service';
import { exifTakenAt } from '../storage/exif';
import { CONTENT_TYPES, newKey, sniffImage } from '../storage/storage-keys';
import { StorageService } from '../storage/storage.service';
import {
  type CreateTaskInput,
  type ListTasksInput,
  type TaskCommentInput,
  type TaskReactionInput,
  type UpdateTaskInput,
  type VoluntaryTaskInput,
} from './tasks.schemas';

/** Task photos: JPEG or PNG up to 10 MB (spec section 12). */
export const MAX_TASK_PHOTO_BYTES = 10 * 1024 * 1024;
/** A capture token is valid this long after the camera opens. */
export const CAPTURE_TOKEN_MINUTES = 5;
/** A photo whose camera time is older than this is treated as picked from the gallery. */
export const MAX_PHOTO_AGE_MINUTES = 10;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const dateOf = (d: string) => new Date(`${d}T00:00:00Z`);

const SYSTEM_USER = '00000000-0000-4000-8000-000000000000';

@Injectable()
export class TasksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
  ) {}

  create(user: AuthUser, org: OrgContext, input: CreateTaskInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const who = await this.audience(tx, org, input);
      const task = await tx.task.create({
        data: {
          organizationId: org.organizationId,
          assigneeId: who.ids.length === 1 && !who.forAll ? who.ids[0]! : null,
          forAll: who.forAll,
          createdById: user.userId,
          title: input.title,
          description: input.description ?? null,
          dueDate: dateOf(input.dueDate),
          assignees: who.forAll
            ? undefined
            : // organization_id comes from the task through the composite key.
              { create: who.ids.map((employeeId) => ({ employeeId })) },
        },
        include: { assignees: { select: { employeeId: true } } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'task.create',
        entity: 'task',
        entityId: task.id,
        after: task,
      });
      // TSK-1: the people it is for are notified (for everyone: today's employees).
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: who.forAll ? await this.employees(tx, org) : who.ids,
        type: 'task.assigned',
        payload: {
          taskId: task.id,
          title: task.title,
          dueDate: input.dueDate,
          byId: user.userId,
        },
      });
      return this.present(tx, task.id);
    });
  }

  /** Who a create or update names: everyone, or a checked list of active members. */
  private async audience(
    tx: Tx,
    org: OrgContext,
    input: { assigneeId?: string; assigneeIds?: string[]; forAll?: boolean },
  ): Promise<{ forAll: boolean; ids: string[] }> {
    if (input.forAll) return { forAll: true, ids: [] };
    const ids = [...new Set(input.assigneeIds ?? (input.assigneeId ? [input.assigneeId] : []))];
    await activeMembers(tx, org.organizationId, ids);
    return { forAll: false, ids };
  }

  private async employees(tx: Tx, org: OrgContext): Promise<string[]> {
    const rows = await tx.membership.findMany({
      where: { organizationId: org.organizationId, status: 'active', role: 'employee' },
      select: { userId: true },
    });
    return rows.map((r) => r.userId);
  }

  /** Tasks this person may see and finish: theirs, shared with them, or for everyone. */
  private forPerson(userId: string) {
    return [
      { assigneeId: userId },
      { forAll: true },
      { assignees: { some: { employeeId: userId } } },
    ];
  }

  /** Admins and the bot see every task; an employee sees tasks assigned to them. */
  list(user: AuthUser, org: OrgContext, input: ListTasksInput) {
    const all = orgCan(org, 'tasks.manage');
    return this.db.run(dbContext(user, org), async (tx) => {
      const where = {
        organizationId: org.organizationId,
        ...(input.status ? { status: input.status } : {}),
        ...(input.type ? { taskType: input.type } : {}),
        ...(all ? {} : { OR: this.forPerson(user.userId) }),
      };
      if (input.status === 'done') return this.done(tx, org, where, input.date);
      const rows = await tx.task.findMany({
        where,
        orderBy: [{ status: 'asc' }, { dueDate: 'asc' }, { createdAt: 'asc' }],
        select: { id: true },
        take: 500,
      });
      return {
        items: await Promise.all(rows.map((r) => this.present(tx, r.id))),
        nextCursor: null,
      };
    });
  }

  /**
   * Decided 2026-12-02: done tasks by the day they were finished (organization time), newest
   * first, with the nearest earlier and later days that have any, to step through day by day.
   * Before, done tasks came oldest due date first and stopped at 500, so recent ones went missing.
   */
  private async done(
    tx: Tx,
    org: OrgContext,
    where: Prisma.TaskWhereInput,
    date: string | undefined,
  ) {
    if (!date) {
      const rows = await tx.task.findMany({
        where,
        orderBy: [{ completedAt: 'desc' }, { id: 'asc' }],
        select: { id: true },
        take: 500,
      });
      return { items: await this.presentAll(tx, rows), nextCursor: null };
    }
    const { timezone } = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { timezone: true },
    });
    const start = zonedToUtc(date, '00:00', timezone);
    const end = zonedToUtc(addDays(date, 1), '00:00', timezone);
    const rows = await tx.task.findMany({
      where: { ...where, completedAt: { gte: start, lt: end } },
      orderBy: [{ completedAt: 'desc' }, { id: 'asc' }],
      select: { id: true },
      take: 500,
    });
    const before = await tx.task.findFirst({
      where: { ...where, completedAt: { lt: start } },
      orderBy: { completedAt: 'desc' },
      select: { completedAt: true },
    });
    const after = await tx.task.findFirst({
      where: { ...where, completedAt: { gte: end } },
      orderBy: { completedAt: 'asc' },
      select: { completedAt: true },
    });
    return {
      items: await this.presentAll(tx, rows),
      nextCursor: null,
      date,
      prevDate: before?.completedAt ? localDate(timezone, before.completedAt) : null,
      nextDate: after?.completedAt ? localDate(timezone, after.completedAt) : null,
    };
  }

  private async presentAll(tx: Tx, rows: { id: string }[]) {
    const out = [];
    for (const r of rows) out.push(await this.present(tx, r.id));
    return out;
  }

  /**
   * Decided 2026-12-02: any employee logs work they did on their own. The task is theirs, due
   * today, and is finished the usual way, with a camera photo (CLAUDE.md rule 5); the admins are
   * told when it is done.
   */
  voluntary(user: AuthUser, org: OrgContext, input: VoluntaryTaskInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const { timezone } = await tx.organization.findUniqueOrThrow({
        where: { id: org.organizationId },
        select: { timezone: true },
      });
      const task = await tx.task.create({
        data: {
          organizationId: org.organizationId,
          assigneeId: user.userId,
          createdById: user.userId,
          title: input.title,
          description: input.description ?? null,
          dueDate: dateOf(localDate(timezone)),
          voluntary: true,
          assignees: { create: [{ employeeId: user.userId }] },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'task.voluntary',
        entity: 'task',
        entityId: task.id,
        after: task,
      });
      return this.present(tx, task.id);
    });
  }

  /**
   * Decided 2026-12-02: a voluntary task left without its photo (the camera was closed) can be
   * taken back by the person who wrote it, while it is open. Audited with what it was.
   */
  cancelVoluntary(user: AuthUser, org: OrgContext, id: string, version: number) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const task = await tx.task.findFirst({
        where: {
          id,
          organizationId: org.organizationId,
          createdById: user.userId,
          voluntary: true,
        },
      });
      if (!task) throw Errors.notFound('Task');
      if (task.status === 'done') throw Errors.conflict('TASK_DONE', 'This task is already done.');
      await tx.taskAssignee.deleteMany({
        where: { taskId: id, organizationId: org.organizationId },
      });
      const gone = await tx.task.deleteMany({ where: { id, version, status: 'open' } });
      if (gone.count === 0) throw Errors.versionConflict();
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'task.voluntary.cancel',
        entity: 'task',
        entityId: id,
        before: task,
      });
    });
  }

  get(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const task = await this.visible(tx, user, org, id);
      return this.present(tx, task.id);
    });
  }

  update(user: AuthUser, org: OrgContext, id: string, version: number, input: UpdateTaskInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const before = await tx.task.findFirst({ where: { id, organizationId: org.organizationId } });
      if (!before) throw Errors.notFound('Task');
      if (before.status === 'done')
        throw Errors.conflict('TASK_DONE', 'A done task cannot be changed.');
      if (before.version !== version) throw Errors.versionConflict();
      const changesWho =
        input.assigneeId !== undefined ||
        input.assigneeIds !== undefined ||
        input.forAll !== undefined;
      const who = changesWho ? await this.audience(tx, org, input) : null;
      const beforeIds = new Set([
        ...(before.assigneeId ? [before.assigneeId] : []),
        ...(
          await tx.taskAssignee.findMany({ where: { taskId: id }, select: { employeeId: true } })
        ).map((a) => a.employeeId),
      ]);
      const result = await tx.task.updateMany({
        where: { id, version },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(who
            ? {
                forAll: who.forAll,
                assigneeId: who.ids.length === 1 && !who.forAll ? who.ids[0]! : null,
              }
            : {}),
          ...(input.dueDate !== undefined ? { dueDate: dateOf(input.dueDate) } : {}),
          version: { increment: 1 },
        },
      });
      if (result.count !== 1) throw Errors.versionConflict();
      if (who) {
        await tx.taskAssignee.deleteMany({ where: { taskId: id } });
        if (who.ids.length) {
          await tx.taskAssignee.createMany({
            data: who.ids.map((employeeId) => ({
              organizationId: org.organizationId,
              taskId: id,
              employeeId,
            })),
          });
        }
      }
      const after = await tx.task.findUniqueOrThrow({
        where: { id },
        include: { assignees: { select: { employeeId: true } } },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'task.update',
        entity: 'task',
        entityId: id,
        before: { ...before, assigneeIds: [...beforeIds] },
        after,
      });
      // People newly given the task are told.
      if (who) {
        const now = who.forAll && !before.forAll ? await this.employees(tx, org) : who.ids;
        const added = now.filter((u) => !beforeIds.has(u));
        if (added.length) {
          await this.notifications.notify(tx, {
            organizationId: org.organizationId,
            userIds: added,
            type: 'task.assigned',
            payload: { taskId: id, title: after.title, byId: user.userId },
          });
        }
      }
      return this.present(tx, id);
    });
  }

  /**
   * TSK-2, step 1: the app asks for a one-time token as it opens the camera. The photo must be
   * sent with it within CAPTURE_TOKEN_MINUTES.
   */
  captureToken(user: AuthUser, org: OrgContext, id: string) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const task = await this.ownOpenTask(tx, user, org, id);
      const token = randomBytes(24).toString('base64url');
      const expiresAt = new Date(Date.now() + CAPTURE_TOKEN_MINUTES * 60_000);
      await tx.task.update({
        where: { id: task.id },
        data: { captureTokenHash: hash(token), captureTokenExpires: expiresAt },
      });
      return { captureToken: token, expiresAt };
    });
  }

  /**
   * TSK-2, step 2: done only with a camera photo (CLAUDE.md rule 5). Gallery uploads are refused:
   * the photo needs the fresh one-time capture token, and a JPEG whose camera time is older than
   * MAX_PHOTO_AGE_MINUTES is rejected. Capture time is recorded by the server.
   */
  complete(
    user: AuthUser,
    org: OrgContext,
    id: string,
    captureToken: string | undefined,
    file: Express.Multer.File | undefined,
  ) {
    if (!file) throw Errors.validation({ photo: ['Take a picture to finish the task.'] });
    if (!captureToken)
      throw Errors.validation({
        captureToken: ['Open the camera from the app to take the picture.'],
      });
    if (file.size > MAX_TASK_PHOTO_BYTES)
      throw Errors.validation({ photo: ['Use a photo of at most 10 MB.'] });
    const ext = sniffImage(file.buffer);
    if (ext !== 'jpg' && ext !== 'png')
      throw Errors.validation({ photo: ['Use a JPEG or PNG photo from the camera.'] });
    return this.db.run(dbContext(user, org), async (tx) => {
      const task = await this.ownOpenTask(tx, user, org, id);
      const now = new Date();
      if (
        !task.captureTokenHash ||
        !task.captureTokenExpires ||
        task.captureTokenExpires < now ||
        task.captureTokenHash !== hash(captureToken)
      ) {
        throw Errors.unprocessable(
          'CAMERA_REQUIRED',
          'Take the picture with the camera in the app; gallery pictures are not accepted.',
        );
      }
      const taken = exifTakenAt(file.buffer);
      if (taken) {
        const { timezone } = await tx.organization.findUniqueOrThrow({
          where: { id: org.organizationId },
          select: { timezone: true },
        });
        const [d, t] = taken.split(' ') as [string, string];
        const takenAt = zonedToUtc(d.replaceAll(':', '-'), t.slice(0, 5), timezone);
        if (now.getTime() - takenAt.getTime() > MAX_PHOTO_AGE_MINUTES * 60_000) {
          throw Errors.unprocessable(
            'CAMERA_REQUIRED',
            'This picture was taken earlier; take a new one with the camera.',
          );
        }
      }
      const key = newKey(org.organizationId, 'task', ext);
      await this.storage.put(key, file.buffer, CONTENT_TYPES[ext]);
      await tx.taskPhoto.create({
        data: {
          organizationId: org.organizationId,
          taskId: task.id,
          fileUrl: key,
          contentType: CONTENT_TYPES[ext],
          sizeBytes: file.size,
        },
      });
      await tx.task.update({
        where: { id: task.id },
        data: {
          status: 'done',
          completedAt: now,
          completedById: user.userId,
          captureTokenHash: null,
          captureTokenExpires: null,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'task.complete',
        entity: 'task',
        entityId: task.id,
        before: { status: 'open' },
        after: { status: 'done', completedAt: now, photoKey: key },
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        // A manager who finished their own task is not told about it.
        userIds: (await this.notifications.adminsAndManagers(tx, org.organizationId)).filter(
          (id) => id !== user.userId,
        ),
        type: 'task.completed',
        payload: {
          taskId: task.id,
          title: task.title,
          by: user.userId,
          ...(task.voluntary ? { voluntary: true } : {}),
        },
      });
      return this.present(tx, task.id);
    });
  }

  /**
   * Decided 2026-12-04: a reaction on a done task (one per person; another one replaces it, null
   * takes it back). The person who did the task is told.
   */
  react(user: AuthUser, org: OrgContext, id: string, input: TaskReactionInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const task = await this.doneTask(tx, user, org, id);
      const key = { taskId_userId: { taskId: task.id, userId: user.userId } };
      const old = await tx.taskReaction.findUnique({ where: key });
      if ((old?.reaction ?? null) !== input.reaction) {
        await tx.taskReaction.upsert({
          where: key,
          create: {
            organizationId: org.organizationId,
            taskId: task.id,
            userId: user.userId,
            reaction: input.reaction,
          },
          update: { reaction: input.reaction },
        });
        await this.audit.record(tx, {
          organizationId: org.organizationId,
          actor: actorFor(user),
          action: 'task.react',
          entity: 'task',
          entityId: task.id,
          before: { reaction: old?.reaction ?? null },
          after: { reaction: input.reaction },
        });
        if (input.reaction) {
          await this.notifications.notify(tx, {
            organizationId: org.organizationId,
            userIds: await this.feedbackAudience(tx, org, task, user.userId, false),
            type: 'task.reaction',
            payload: {
              taskId: task.id,
              title: task.title,
              reaction: input.reaction,
              byId: user.userId,
              date: await this.doneDay(tx, org, task.completedAt),
            },
          });
        }
      }
      return this.present(tx, task.id);
    });
  }

  /**
   * Decided 2026-12-04: a comment on a done task. The person who did it is told; so are the
   * one who gave the task and earlier commenters, so a reply reaches the admin.
   */
  comment(user: AuthUser, org: OrgContext, id: string, input: TaskCommentInput) {
    return this.db.run(dbContext(user, org), async (tx) => {
      const task = await this.doneTask(tx, user, org, id);
      const c = await tx.taskComment.create({
        data: {
          organizationId: org.organizationId,
          taskId: task.id,
          authorId: user.userId,
          body: input.body,
        },
      });
      await this.audit.record(tx, {
        organizationId: org.organizationId,
        actor: actorFor(user),
        action: 'task.comment',
        entity: 'task',
        entityId: task.id,
        after: { commentId: c.id, body: c.body },
      });
      await this.notifications.notify(tx, {
        organizationId: org.organizationId,
        userIds: await this.feedbackAudience(tx, org, task, user.userId, true),
        type: 'task.comment',
        payload: {
          taskId: task.id,
          title: task.title,
          text: input.body.length > 140 ? `${input.body.slice(0, 139)}…` : input.body,
          byId: user.userId,
          date: await this.doneDay(tx, org, task.completedAt),
        },
      });
      return this.present(tx, task.id);
    });
  }

  /** A done task the caller may see: any for admins; for employees, tasks that were theirs. */
  private async doneTask(tx: Tx, user: AuthUser, org: OrgContext, id: string) {
    const task = await this.visible(tx, user, org, id);
    if (task.status !== 'done')
      throw Errors.conflict('TASK_NOT_DONE', 'Reactions and comments are for done tasks.');
    return task;
  }

  /** The organization's day the task was done, so a notice opens Tasks › Done at that day. */
  private async doneDay(tx: Tx, org: OrgContext, at: Date | null): Promise<string | null> {
    if (!at) return null;
    const { timezone } = await tx.organization.findUniqueOrThrow({
      where: { id: org.organizationId },
      select: { timezone: true },
    });
    return localDate(timezone, at);
  }

  /** Who hears about feedback: whoever did it, plus (for comments) the giver and earlier commenters. */
  private async feedbackAudience(
    tx: Tx,
    org: OrgContext,
    task: { id: string; completedById: string | null; createdById: string },
    actorId: string,
    thread: boolean,
  ): Promise<string[]> {
    const ids = new Set<string>(task.completedById ? [task.completedById] : []);
    if (thread) {
      ids.add(task.createdById);
      const earlier = await tx.taskComment.findMany({
        where: { organizationId: org.organizationId, taskId: task.id },
        select: { authorId: true },
      });
      for (const e of earlier) ids.add(e.authorId);
    }
    ids.delete(actorId);
    ids.delete(SYSTEM_USER);
    if (!ids.size) return [];
    // Only people still in the organization.
    const rows = await tx.membership.findMany({
      where: { organizationId: org.organizationId, userId: { in: [...ids] }, status: 'active' },
      select: { userId: true },
    });
    return [...new Set(rows.map((r) => r.userId))];
  }

  /**
   * Decided 2026-11-30: a task still open after its due day is told to the admins, once (the
   * morning after, by the organization's time zone), with who it was for. Repeating tasks' daily
   * tasks count too. Run by the "task-overdue" job.
   */
  async notifyOverdue(now = new Date()): Promise<number> {
    const orgs = await this.db.run({ organizationId: null, userId: SYSTEM_USER }, (tx) =>
      tx.organization.findMany({ select: { id: true, timezone: true } }),
    );
    let sent = 0;
    for (const o of orgs) {
      sent += await this.db.run({ organizationId: o.id, userId: null }, async (tx) => {
        const today = localDate(o.timezone, now);
        const tasks = await tx.task.findMany({
          where: {
            organizationId: o.id,
            status: 'open',
            taskType: 'general',
            // Their own log, not work anyone asked for.
            voluntary: false,
            dueDate: { lt: new Date(`${today}T00:00:00Z`) },
            // Only the last week, so a new rule never floods admins with old tasks.
            AND: [
              { dueDate: { gte: new Date(Date.parse(`${today}T00:00:00Z`) - 7 * 86_400_000) } },
            ],
          },
          include: { assignees: { select: { employeeId: true } } },
        });
        if (!tasks.length) return 0;
        const admins = await this.notifications.adminsAndManagers(tx, o.id);
        const people = await orgPeople(
          tx,
          o.id,
          tasks.flatMap((t) => [
            ...(t.assigneeId ? [t.assigneeId] : []),
            ...t.assignees.map((a) => a.employeeId),
          ]),
        );
        for (const t of tasks) {
          const ids = [
            ...new Set([
              ...(t.assigneeId ? [t.assigneeId] : []),
              ...t.assignees.map((a) => a.employeeId),
            ]),
          ];
          await this.notifications.notify(tx, {
            organizationId: o.id,
            userIds: admins,
            type: 'task.overdue',
            payload: {
              taskId: t.id,
              title: t.title,
              dueDate: t.dueDate!.toISOString().slice(0, 10),
              forAll: t.forAll,
              names: ids.map((id) => people.get(id)?.name ?? '').filter(Boolean),
            },
            dedupeKey: `task.overdue:${t.id}`,
          });
        }
        return tasks.length;
      });
    }
    return sent;
  }

  private async ownOpenTask(tx: Tx, user: AuthUser, org: OrgContext, id: string) {
    const task = await tx.task.findFirst({
      where: { id, organizationId: org.organizationId, OR: this.forPerson(user.userId) },
    });
    if (!task) throw Errors.notFound('Task');
    if (task.status === 'done') throw Errors.conflict('TASK_DONE', 'This task is already done.');
    return task;
  }

  private async visible(tx: Tx, user: AuthUser, org: OrgContext, id: string) {
    const task = await tx.task.findFirst({
      where: {
        id,
        organizationId: org.organizationId,
        ...(orgCan(org, 'tasks.manage') ? {} : { OR: this.forPerson(user.userId) }),
      },
    });
    if (!task) throw Errors.notFound('Task');
    return task;
  }

  /** TSK-3: done tasks carry the photo (short-lived link), completion time and who did it. */
  async present(tx: Tx, id: string) {
    const task = await tx.task.findUniqueOrThrow({
      where: { id },
      include: {
        photos: { orderBy: { takenAt: 'desc' } },
        ingredientOrders: { select: { id: true } },
        assignees: { select: { employeeId: true }, orderBy: { createdAt: 'asc' } },
        reactions: {
          where: { reaction: { not: null } },
          select: { userId: true, reaction: true },
          orderBy: { updatedAt: 'asc' },
        },
        comments: {
          select: { id: true, authorId: true, body: true, createdAt: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    const shared = task.assignees.map((a) => a.employeeId);
    const ids = [
      task.assigneeId,
      task.completedById,
      task.createdById,
      ...shared,
      ...task.reactions.map((r) => r.userId),
      ...task.comments.map((c) => c.authorId),
    ].filter((x): x is string => !!x);
    // Decided 2026-11-29: as the organization names them.
    const people = [...(await orgPeople(tx, task.organizationId, ids)).values()].map((x) => ({
      id: x.id,
      name: x.name,
    }));
    const person = (pid: string | null) =>
      pid ? (people.find((p) => p.id === pid) ?? null) : null;
    return {
      id: task.id,
      type: task.taskType,
      title: task.title,
      description: task.description,
      assignee: person(task.assigneeId),
      assignees: (shared.length ? shared : task.assigneeId ? [task.assigneeId] : [])
        .map(person)
        .filter((p): p is { id: string; name: string } => p !== null),
      forAll: task.forAll,
      voluntary: task.voluntary,
      createdBy: person(task.createdById),
      dueDate: task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null,
      recurringTaskId: task.recurringTaskId,
      status: task.status,
      completedAt: task.completedAt,
      completedBy: person(task.completedById),
      photos: await Promise.all(
        task.photos.map(async (p) => ({
          id: p.id,
          url: await this.storage.signedUrl(p.fileUrl),
          takenAt: p.takenAt,
        })),
      ),
      ingredientOrderId: task.ingredientOrders[0]?.id ?? null,
      // Decided 2026-12-04: reactions and comments on done tasks.
      reactions: task.reactions.map((r) => ({
        reaction: r.reaction!,
        person: person(r.userId) ?? { id: r.userId, name: '' },
      })),
      comments: task.comments.map((c) => ({
        id: c.id,
        author: person(c.authorId) ?? { id: c.authorId, name: '' },
        body: c.body,
        createdAt: c.createdAt,
      })),
      version: task.version,
      createdAt: task.createdAt,
    };
  }
}
