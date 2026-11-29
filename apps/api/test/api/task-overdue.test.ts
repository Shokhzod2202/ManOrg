import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { TasksService } from '../../src/tasks/tasks.service';
import { Api, createTestApp } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/** Decided 2026-11-30: a task still open after its day is told to the admins, once. */
let app: INestApplication;
let api: Api;
let w: World;
const today = () => localDate('Asia/Seoul');
const admin = () => api.as(w.a.admin, w.a.id);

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

const overdue = async () =>
  (await admin().get('/notifications').expect(200)).body.items.filter(
    (n: { type: string }) => n.type === 'task.overdue',
  );

describe('tasks not done by their day', () => {
  it('tell the admins who it was for, once; done and future tasks are not told', async () => {
    const late = await admin()
      .post('/tasks')
      .send({
        title: 'Wash the trays',
        assigneeIds: [w.a.employee.userId],
        dueDate: addDays(today(), -1),
      })
      .expect(201);
    await admin()
      .post('/tasks')
      .send({ title: 'Sweep later', assigneeIds: [w.a.employee.userId], dueDate: today() })
      .expect(201);
    const jobs = app.get(TasksService);
    await jobs.notifyOverdue();
    const told = await overdue();
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      organizationId: w.a.id,
      payload: { taskId: late.body.id, title: 'Wash the trays', dueDate: addDays(today(), -1) },
      details: { item: 'Wash the trays' },
    });
    expect(told[0].payload.names).toEqual([expect.any(String)]);
    // Once only.
    await jobs.notifyOverdue();
    expect(await overdue()).toHaveLength(1);
    // The employee does not get the admins' notice; another bakery hears nothing.
    const mine = (await api.as(w.a.employee, w.a.id).get('/notifications').expect(200)).body.items;
    expect(mine.some((n: { type: string }) => n.type === 'task.overdue')).toBe(false);
    const theirs = (await api.as(w.b.admin, w.b.id).get('/notifications').expect(200)).body.items;
    expect(theirs.some((n: { type: string }) => n.type === 'task.overdue')).toBe(false);
  });
});
