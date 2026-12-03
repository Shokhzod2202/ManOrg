import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate, localTime } from '../../src/common/time';
import { jpegWithExifDate } from '../../src/storage/exif';
import { Api, auditFor, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/** Decided 2026-12-02: voluntary tasks, and done tasks looked up day by day. */
let app: INestApplication;
let api: Api;
let w: World;
const TZ = 'Asia/Seoul';

const freshPhoto = () => {
  const now = new Date();
  return jpegWithExifDate(`${localDate(TZ, now).replaceAll('-', ':')} ${localTime(TZ, now)}:00`);
};

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
  w = await buildWorld(api);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

async function logAndFinish(title: string, bakery: World['a'] = w.a) {
  const made = await api
    .as(bakery.employee, bakery.id)
    .post('/tasks/voluntary')
    .send({ title })
    .expect(201);
  const token = await api
    .as(bakery.employee, bakery.id)
    .post(`/tasks/${made.body.id}/capture-token`)
    .expect(201);
  const done = await api
    .as(bakery.employee, bakery.id)
    .post(`/tasks/${made.body.id}/complete`)
    .field('captureToken', token.body.captureToken)
    .attach('photo', freshPhoto(), 'now.jpg')
    .expect(200);
  return done.body as { id: string; status: string; voluntary: boolean };
}

describe('voluntary tasks', () => {
  it('any employee logs one; it is theirs, due today, audited, and finished with a photo', async () => {
    const made = await api
      .as(w.a.employee, w.a.id)
      .post('/tasks/voluntary')
      .send({ title: 'Cleaned the flour room', description: 'Shelves and floor' })
      .expect(201);
    expect(made.body).toMatchObject({
      title: 'Cleaned the flour room',
      voluntary: true,
      status: 'open',
      dueDate: localDate(TZ),
      assignee: { id: w.a.employee.userId },
      createdBy: { id: w.a.employee.userId },
    });
    const audit = await auditFor(made.body.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual(['task.voluntary']);

    const done = await logAndFinish('Washed the trays');
    expect(done).toMatchObject({ status: 'done', voluntary: true });
    const inbox = await api.as(w.a.admin).get('/notifications').expect(200);
    expect(
      inbox.body.items.find(
        (n: { type: string; payload: { taskId: string } }) =>
          n.type === 'task.completed' && n.payload.taskId === done.id,
      ),
    ).toMatchObject({ payload: expect.objectContaining({ voluntary: true }) });
  });

  it('needs a title, and is for employees only', async () => {
    await api.as(w.a.employee, w.a.id).post('/tasks/voluntary').send({ title: ' ' }).expect(400);
    await api.as(w.a.admin, w.a.id).post('/tasks/voluntary').send({ title: 'x' }).expect(403);
    // Another bakery's employee cannot see this one.
    await api.as(w.b.employee, w.a.id).post('/tasks/voluntary').send({ title: 'x' }).expect(404);
  });

  it('can be taken back by its writer before the photo, not after; audited', async () => {
    const made = await api
      .as(w.a.employee, w.a.id)
      .post('/tasks/voluntary')
      .send({ title: 'Typo' })
      .expect(201);
    await api.as(w.a.employee, w.a.id).delete(`/tasks/${made.body.id}`).expect(428);
    await api
      .as(w.a.admin, w.a.id)
      .delete(`/tasks/${made.body.id}`)
      .set('If-Match', String(made.body.version))
      .expect(403);
    await api
      .as(w.b.employee, w.b.id)
      .delete(`/tasks/${made.body.id}`)
      .set('If-Match', String(made.body.version))
      .expect(404);
    await api
      .as(w.a.employee, w.a.id)
      .delete(`/tasks/${made.body.id}`)
      .set('If-Match', String(made.body.version))
      .expect(204);
    await api.as(w.a.employee, w.a.id).get(`/tasks/${made.body.id}`).expect(404);
    const audit = await auditFor(made.body.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual(['task.voluntary', 'task.voluntary.cancel']);

    const done = await logAndFinish('Swept the yard');
    const res = await api
      .as(w.a.employee, w.a.id)
      .delete(`/tasks/${done.id}`)
      .set('If-Match', '2')
      .expect(409);
    expect(res.body.error.code).toBe('TASK_DONE');
  });

  it('cannot remove a task an admin gave', async () => {
    const given = await api
      .as(w.a.admin, w.a.id)
      .post('/tasks')
      .send({ title: 'Ovens', assigneeId: w.a.employee.userId, dueDate: localDate(TZ) })
      .expect(201);
    await api
      .as(w.a.employee, w.a.id)
      .delete(`/tasks/${given.body.id}`)
      .set('If-Match', String(given.body.version))
      .expect(404);
  });
});

describe('done tasks day by day', () => {
  it('lists the day’s done tasks newest first, with the nearest days that have any', async () => {
    const today = localDate(TZ);
    const old = await logAndFinish('Old work');
    // Finished three days ago (set in the database: the server time is the only clock).
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000);
    await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
      tx.task.update({ where: { id: old.id }, data: { completedAt: threeDaysAgo } }),
    );
    const first = await logAndFinish('First today');
    const second = await logAndFinish('Second today');
    await logAndFinish('Other bakery', w.b);

    const day = await api.as(w.a.admin, w.a.id).get(`/tasks?status=done&date=${today}`).expect(200);
    const ids = day.body.items.map((t: { id: string }) => t.id);
    expect(ids.indexOf(second.id)).toBeLessThan(ids.indexOf(first.id));
    expect(ids).not.toContain(old.id);
    expect(day.body.items.map((t: { title: string }) => t.title)).not.toContain('Other bakery');
    expect(day.body).toMatchObject({
      date: today,
      prevDate: localDate(TZ, threeDaysAgo),
      nextDate: null,
    });

    const back = await api
      .as(w.a.employee, w.a.id)
      .get(`/tasks?status=done&date=${localDate(TZ, threeDaysAgo)}`)
      .expect(200);
    expect(back.body.items.map((t: { id: string }) => t.id)).toEqual([old.id]);
    expect(back.body).toMatchObject({ prevDate: null, nextDate: today });

    const empty = await api
      .as(w.a.admin, w.a.id)
      .get(`/tasks?status=done&date=${addDays(today, -1)}`)
      .expect(200);
    expect(empty.body.items).toEqual([]);
    expect(empty.body.nextDate).toBe(today);

    const all = await api.as(w.a.admin, w.a.id).get('/tasks?status=done').expect(200);
    expect(all.body.items[0].id).toBe(second.id);
    await api.as(w.a.admin, w.a.id).get('/tasks?status=done&date=2026-1-1').expect(400);
  });
});
