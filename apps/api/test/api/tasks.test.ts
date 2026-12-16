import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localDate, localTime, weekdayIn } from '../../src/common/time';
import { jpegWithExifDate } from '../../src/storage/exif';
import { IngredientOrdersService } from '../../src/tasks/ingredient-orders.service';
import { Api, auditFor, createTestApp, PNG } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

let app: INestApplication;
let api: Api;
let w: World;
const TZ = 'Asia/Seoul';

/** EXIF time "YYYY:MM:DD HH:MM:SS" for minutes ago, in Seoul local time. */
function exifAgo(minutes: number): string {
  const at = new Date(Date.now() - minutes * 60_000);
  return `${localDate(TZ, at).replaceAll('-', ':')} ${localTime(TZ, at)}:00`;
}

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

async function newTask(title = 'Clean the ovens') {
  const res = await api
    .as(w.a.admin, w.a.id)
    .post('/tasks')
    .send({ title, assigneeId: w.a.employee.userId, dueDate: localDate(TZ) })
    .expect(201);
  return res.body.id as string;
}

describe('tasks (TSK-1)', () => {
  it('creates a task, notifies the assignee and audits it', async () => {
    const id = await newTask();
    const task = await api.as(w.a.employee, w.a.id).get(`/tasks/${id}`).expect(200);
    expect(task.body).toMatchObject({
      title: 'Clean the ovens',
      assignee: { id: w.a.employee.userId },
      status: 'open',
      photos: [],
    });
    const inbox = await api.as(w.a.employee).get('/notifications?unread=true').expect(200);
    expect(inbox.body.items[0]).toMatchObject({
      type: 'task.assigned',
      payload: expect.objectContaining({ taskId: id }),
    });
    await api.as(w.a.employee).post(`/notifications/${inbox.body.items[0].id}/read`).expect(204);
    const after = await api.as(w.a.employee).get('/notifications?unread=true').expect(200);
    expect(after.body.items.map((n: { id: string }) => n.id)).not.toContain(inbox.body.items[0].id);
    const audit = await auditFor(id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['task.create']);
  });

  it('is created by admins only; employees see only their own tasks', async () => {
    await api
      .as(w.a.employee, w.a.id)
      .post('/tasks')
      .send({ title: 'x', assigneeId: w.a.employee.userId, dueDate: '2026-12-01' })
      .expect(403);
    const other = await api
      .as(w.a.admin, w.a.id)
      .post('/tasks')
      .send({ title: 'Admin job', assigneeId: w.a.admin.userId, dueDate: '2026-12-01' })
      .expect(201);
    const mine = await api.as(w.a.employee, w.a.id).get('/tasks').expect(200);
    expect(mine.body.items.map((t: { id: string }) => t.id)).not.toContain(other.body.id);
    await api.as(w.a.employee, w.a.id).get(`/tasks/${other.body.id}`).expect(404);
  });

  it('refuses an assignee from another organization', async () => {
    await api
      .as(w.a.admin, w.a.id)
      .post('/tasks')
      .send({ title: 'x', assigneeId: w.b.employee.userId, dueDate: '2026-12-01' })
      .expect(400);
  });
});

describe('completing a task with a camera photo (TSK-2, TSK-3)', () => {
  it('cannot be done without a photo', async () => {
    const id = await newTask();
    const res = await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/complete`)
      .field('captureToken', 'x'.repeat(20))
      .expect(400);
    expect(res.body.error.fields).toHaveProperty('photo');
  });

  it('refuses a photo without a fresh capture token (gallery upload)', async () => {
    const id = await newTask();
    const res = await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/complete`)
      .field('captureToken', 'made-up-token-123456')
      .attach('photo', PNG, 'gallery.png')
      .expect(422);
    expect(res.body.error.code).toBe('CAMERA_REQUIRED');
  });

  it('refuses a photo whose camera time is old, even with a token', async () => {
    const id = await newTask();
    const token = await api.as(w.a.employee, w.a.id).post(`/tasks/${id}/capture-token`).expect(201);
    const res = await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/complete`)
      .field('captureToken', token.body.captureToken)
      .attach('photo', jpegWithExifDate(exifAgo(60 * 24)), 'old.jpg')
      .expect(422);
    expect(res.body.error.code).toBe('CAMERA_REQUIRED');
  });

  it('completes with a fresh camera photo; the admin sees photo, time and person', async () => {
    const id = await newTask('Wipe the counters');
    const token = await api.as(w.a.employee, w.a.id).post(`/tasks/${id}/capture-token`).expect(201);
    const res = await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/complete`)
      .field('captureToken', token.body.captureToken)
      .attach('photo', jpegWithExifDate(exifAgo(1)), 'camera.jpg')
      .expect(200);
    expect(res.body).toMatchObject({ status: 'done', completedBy: { id: w.a.employee.userId } });
    const admin = await api.as(w.a.admin, w.a.id).get(`/tasks/${id}`).expect(200);
    expect(admin.body.photos).toHaveLength(1);
    expect(admin.body.photos[0].url).toContain('/api/v1/files/');
    expect(Math.abs(new Date(admin.body.completedAt).getTime() - Date.now())).toBeLessThan(10_000);
    // The token works once.
    await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/complete`)
      .field('captureToken', token.body.captureToken)
      .attach('photo', jpegWithExifDate(exifAgo(1)), 'again.jpg')
      .expect(409);
    const inbox = await api.as(w.a.admin).get('/notifications?unread=true').expect(200);
    expect(inbox.body.items.map((n: { type: string }) => n.type)).toContain('task.completed');
  });

  it('refuses files that are not photos', async () => {
    const id = await newTask();
    const token = await api.as(w.a.employee, w.a.id).post(`/tasks/${id}/capture-token`).expect(201);
    await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/complete`)
      .field('captureToken', token.body.captureToken)
      .attach('photo', Buffer.from('%PDF-1.7'), 'doc.pdf')
      .expect(400);
  });

  it('is only for the assignee', async () => {
    const id = await newTask();
    await api.as(w.a.admin, w.a.id).post(`/tasks/${id}/capture-token`).expect(403);
    await api.as(w.b.employee, w.b.id).post(`/tasks/${id}/capture-token`).expect(404);
  });
});

describe('tasks for several people or for everyone (decided 2026-11-24)', () => {
  const create = (body: Record<string, unknown>) =>
    api
      .as(w.a.admin, w.a.id)
      .post('/tasks')
      .send({ dueDate: localDate(TZ), ...body });
  const titles = async (who: typeof w.a.employee) =>
    (await api.as(who, w.a.id).get('/tasks?status=open').expect(200)).body.items.map(
      (x: { title: string }) => x.title,
    );

  it('a task for everyone reaches people who join later, and one of them finishes it for all', async () => {
    const res = await create({ title: 'Mop the floor', forAll: true }).expect(201);
    expect(res.body).toMatchObject({ forAll: true, assignee: null, assignees: [] });
    const later = await api.hireEmployee(w.a.id, w.a.admin, 'Late Joiner');
    expect(await titles(later)).toContain('Mop the floor');
    expect(await titles(w.a.employee)).toContain('Mop the floor');
    const token = await api
      .as(later, w.a.id)
      .post(`/tasks/${res.body.id}/capture-token`)
      .expect(201);
    await api
      .as(later, w.a.id)
      .post(`/tasks/${res.body.id}/complete`)
      .field('captureToken', token.body.captureToken)
      .attach('photo', jpegWithExifDate(exifAgo(1)), 'camera.jpg')
      .expect(200);
    expect(await titles(w.a.employee)).not.toContain('Mop the floor');
  });

  it('a task for several people is seen by them only; the admin can change who it is for', async () => {
    const other = await api.hireEmployee(w.a.id, w.a.admin, 'Second Baker');
    const third = await api.hireEmployee(w.a.id, w.a.admin, 'Third Baker');
    const res = await create({
      title: 'Count the trays',
      assigneeIds: [w.a.employee.userId, other.userId],
    }).expect(201);
    expect(res.body.assignees.map((p: { id: string }) => p.id).sort()).toEqual(
      [w.a.employee.userId, other.userId].sort(),
    );
    expect(await titles(other)).toContain('Count the trays');
    expect(await titles(third)).not.toContain('Count the trays');
    await api.as(third, w.a.id).get(`/tasks/${res.body.id}`).expect(404);
    // Edited: now Third Baker only; Third Baker is told.
    const edited = await api
      .as(w.a.admin, w.a.id)
      .patch(`/tasks/${res.body.id}`)
      .set('If-Match', String(res.body.version))
      .send({ assigneeIds: [third.userId] })
      .expect(200);
    expect(edited.body).toMatchObject({ assignee: { id: third.userId }, forAll: false });
    expect(await titles(other)).not.toContain('Count the trays');
    expect(await titles(third)).toContain('Count the trays');
    const inbox = await api.as(third).get('/notifications?unread=true').expect(200);
    expect(
      inbox.body.items.some(
        (n: { type: string; payload: { taskId?: string } }) =>
          n.type === 'task.assigned' && n.payload.taskId === res.body.id,
      ),
    ).toBe(true);
    const audit = await auditFor(res.body.id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['task.create', 'task.update']),
    );
  });

  it('works with no employees yet, and refuses people from another organization or two choices', async () => {
    await create({ title: 'X', forAll: true, assigneeIds: [w.a.employee.userId] }).expect(400);
    await create({ title: 'X' }).expect(400);
    await create({ title: 'X', assigneeIds: [w.b.employee.userId] }).expect(400);
    const fresh = await api.register('Solo Owner');
    const org = await api.createOrganization(fresh, 'Solo Bakery', 'provider');
    await api
      .as(fresh, org)
      .post('/tasks')
      .send({ title: 'Clean before opening', forAll: true, dueDate: localDate(TZ) })
      .expect(201);
  });
});

describe('reactions and comments on done tasks (decided 2026-12-04)', () => {
  async function doneTask(title: string) {
    const id = await newTask(title);
    const token = await api.as(w.a.employee, w.a.id).post(`/tasks/${id}/capture-token`).expect(201);
    await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/complete`)
      .field('captureToken', token.body.captureToken)
      .attach('photo', jpegWithExifDate(exifAgo(1)), 'camera.jpg')
      .expect(200);
    return id;
  }
  const inbox = async (type: string, taskId: string) => {
    const res = await api.as(w.a.employee).get('/notifications').expect(200);
    return res.body.items.filter(
      (n: { type: string; payload: { taskId?: string } }) =>
        n.type === type && n.payload.taskId === taskId,
    );
  };

  it('the admin reacts; the person who did it is told and sees it; one reaction per person', async () => {
    const id = await doneTask('Wash the trays');
    const res = await api
      .as(w.a.admin, w.a.id)
      .put(`/tasks/${id}/reaction`)
      .send({ reaction: 'clap' })
      .expect(200);
    expect(res.body.reactions).toEqual([
      { reaction: 'clap', person: { id: w.a.admin.userId, name: expect.any(String) } },
    ]);
    const told = await inbox('task.reaction', id);
    expect(told).toHaveLength(1);
    expect(told[0].payload).toMatchObject({ reaction: 'clap', title: 'Wash the trays' });
    expect(told[0].details).toMatchObject({ item: 'Wash the trays', by: expect.any(String) });
    // Another reaction replaces it; null takes it back.
    await api.as(w.a.admin, w.a.id).put(`/tasks/${id}/reaction`).send({ reaction: 'fire' });
    const seen = await api.as(w.a.employee, w.a.id).get(`/tasks/${id}`).expect(200);
    expect(seen.body.reactions.map((r: { reaction: string }) => r.reaction)).toEqual(['fire']);
    const back = await api
      .as(w.a.admin, w.a.id)
      .put(`/tasks/${id}/reaction`)
      .send({ reaction: null })
      .expect(200);
    expect(back.body.reactions).toEqual([]);
    // Taking it back tells nobody.
    expect(await inbox('task.reaction', id)).toHaveLength(2);
    const audit = await auditFor(id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.filter((a) => a.action === 'task.react')).toHaveLength(3);
  });

  it('comments go both ways: the employee is told, and a reply reaches the admin', async () => {
    const id = await doneTask('Mop the floor');
    await api
      .as(w.a.admin, w.a.id)
      .post(`/tasks/${id}/comments`)
      .send({ body: '  Corners next time, please.  ' })
      .expect(201);
    const told = await inbox('task.comment', id);
    expect(told[0].payload).toMatchObject({ text: 'Corners next time, please.' });
    const reply = await api
      .as(w.a.employee, w.a.id)
      .post(`/tasks/${id}/comments`)
      .send({ body: 'OK, will do.' })
      .expect(201);
    expect(reply.body.comments.map((c: { body: string }) => c.body)).toEqual([
      'Corners next time, please.',
      'OK, will do.',
    ]);
    expect(reply.body.comments[1].author.id).toBe(w.a.employee.userId);
    const admin = await api.as(w.a.admin).get('/notifications').expect(200);
    expect(
      admin.body.items.some(
        (n: { type: string; payload: { taskId?: string } }) =>
          n.type === 'task.comment' && n.payload.taskId === id,
      ),
    ).toBe(true);
    // Nobody is told about their own comment.
    expect(await inbox('task.comment', id)).toHaveLength(1);
    const audit = await auditFor(id, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.filter((a) => a.action === 'task.comment')).toHaveLength(2);
  });

  it('only for done tasks, valid bodies, and never across organizations', async () => {
    const open = await newTask('Not done yet');
    const r1 = await api
      .as(w.a.admin, w.a.id)
      .put(`/tasks/${open}/reaction`)
      .send({ reaction: 'heart' })
      .expect(409);
    expect(r1.body.error.code).toBe('TASK_NOT_DONE');
    const id = await doneTask('Sweep the yard');
    await api
      .as(w.a.admin, w.a.id)
      .put(`/tasks/${id}/reaction`)
      .send({ reaction: 'party' })
      .expect(400);
    await api.as(w.a.admin, w.a.id).post(`/tasks/${id}/comments`).send({ body: '   ' }).expect(400);
    await api
      .as(w.a.admin, w.a.id)
      .post(`/tasks/${id}/comments`)
      .send({ body: 'x'.repeat(1001) })
      .expect(400);
    await api
      .as(w.b.admin, w.b.id)
      .put(`/tasks/${id}/reaction`)
      .send({ reaction: 'heart' })
      .expect(404);
    await api
      .as(w.b.employee, w.b.id)
      .post(`/tasks/${id}/comments`)
      .send({ body: 'hi' })
      .expect(404);
  });
});

describe('ingredient orders: one open order, amount changes, reminders, arrival (decided 2026-12-03)', () => {
  async function newIngredient(name: string) {
    const res = await api
      .as(w.a.admin, w.a.id)
      .post('/ingredients')
      .send({ name, source: 'Market', packQuantity: 1, packUnit: 'kg' })
      .expect(201);
    return res.body.id as string;
  }

  it('refuses a second open order for the same ingredient; the amount is changed instead', async () => {
    const ingredientId = await newIngredient('Rye Flour');
    const first = await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId, quantity: 2 })
      .expect(201);
    const again = await api
      .as(w.a.admin, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId, quantity: 1 })
      .expect(409);
    expect(again.body.error.code).toBe('ALREADY_ORDERED');

    const changed = await api
      .as(w.a.employee, w.a.id)
      .patch(`/ingredient-orders/${first.body.id}`)
      .send({ quantity: 5, note: 'Big weekend' })
      .expect(200);
    expect(changed.body).toMatchObject({ quantity: 5, note: 'Big weekend', status: 'requested' });
    await api
      .as(w.a.employee, w.a.id)
      .patch(`/ingredient-orders/${first.body.id}`)
      .send({ quantity: 5 })
      .expect(400);
    const task = await api.as(w.a.admin, w.a.id).get(`/tasks/${first.body.taskId}`).expect(200);
    expect(task.body.title).toBe('Order 5 packs of Rye Flour');
    const inbox = await api.as(w.a.admin).get('/notifications?unread=true').expect(200);
    expect(
      inbox.body.items.find(
        (n: { type: string; payload: { ingredientOrderId: string } }) =>
          n.type === 'ingredient.changed' && n.payload.ingredientOrderId === first.body.id,
      ),
    ).toMatchObject({ payload: { from: 2, quantity: 5 } });
    // Another organization cannot touch it.
    await api
      .as(w.b.admin, w.b.id)
      .patch(`/ingredient-orders/${first.body.id}`)
      .send({ quantity: 9 })
      .expect(404);

    // Once bought, the amount stays and a new order may be made.
    await api.as(w.a.admin, w.a.id).post(`/ingredient-orders/${first.body.id}/fulfil`).expect(200);
    const late = await api
      .as(w.a.employee, w.a.id)
      .patch(`/ingredient-orders/${first.body.id}`)
      .send({ quantity: 6 })
      .expect(409);
    expect(late.body.error.code).toBe('WRONG_STATUS');
    await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId, quantity: 1 })
      .expect(201);

    // An employee confirms the bought one arrived.
    const checked = await api
      .as(w.a.employee, w.a.id)
      .post(`/ingredient-orders/${first.body.id}/check`)
      .expect(200);
    expect(checked.body).toMatchObject({
      status: 'checked',
      checkedBy: { id: w.a.employee.userId },
    });
    const audit = await auditFor(first.body.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual([
      'ingredient_order.create',
      'ingredient_order.edit',
      'ingredient_order.fulfil',
      'ingredient_order.check',
    ]);
    const edit = audit.find((a) => a.action === 'ingredient_order.edit')!;
    expect(edit.before).toMatchObject({ quantity: 2 });
    expect(edit.after).toMatchObject({ quantity: 5 });
  });

  it('lets an admin log the price paid while shopping (decided 2026-12-08)', async () => {
    const created = await api
      .as(w.a.admin, w.a.id)
      .post('/ingredients')
      .send({
        name: 'Shop Onion',
        source: 'Market',
        packQuantity: 2,
        packUnit: 'kg',
        packPrice: 14_000,
      })
      .expect(201);
    const ingredientId = created.body.id as string;
    const order = await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId, quantity: 6 })
      .expect(201);
    // Only admins log prices; other organizations cannot see the order.
    await api
      .as(w.a.employee, w.a.id)
      .put(`/ingredient-orders/${order.body.id}/price`)
      .send({ packPrice: 13_000 })
      .expect(403);
    await api
      .as(w.b.admin, w.b.id)
      .put(`/ingredient-orders/${order.body.id}/price`)
      .send({ packPrice: 13_000 })
      .expect(404);
    await api
      .as(w.a.admin, w.a.id)
      .put(`/ingredient-orders/${order.body.id}/price`)
      .send({ packPrice: -1 })
      .expect(400);

    // A one-off price leaves the ingredient's price alone.
    const once = await api
      .as(w.a.admin, w.a.id)
      .put(`/ingredient-orders/${order.body.id}/price`)
      .send({ packPrice: 12_000, fromNow: false })
      .expect(200);
    expect(once.body.packPrice).toBe(12_000);
    let prices = await api
      .as(w.a.admin, w.a.id)
      .get(`/ingredients/${ingredientId}/prices`)
      .expect(200);
    expect(prices.body.items.map((p: { packPrice: number }) => p.packPrice)).toEqual([14_000]);

    // By default it becomes the price from now on; works after marking it bought too.
    await api.as(w.a.admin, w.a.id).post(`/ingredient-orders/${order.body.id}/fulfil`).expect(200);
    const kept = await api
      .as(w.a.admin, w.a.id)
      .put(`/ingredient-orders/${order.body.id}/price`)
      .send({ packPrice: 15_000 })
      .expect(200);
    expect(kept.body).toMatchObject({ packPrice: 15_000, status: 'fulfilled' });
    prices = await api.as(w.a.admin, w.a.id).get(`/ingredients/${ingredientId}/prices`).expect(200);
    expect(prices.body.items.map((p: { packPrice: number }) => p.packPrice)).toEqual([
      15_000, 14_000,
    ]);

    // Once it has arrived the price is closed.
    await api.as(w.a.admin, w.a.id).post(`/ingredient-orders/${order.body.id}/check`).expect(200);
    const late = await api
      .as(w.a.admin, w.a.id)
      .put(`/ingredient-orders/${order.body.id}/price`)
      .send({ packPrice: 16_000 })
      .expect(409);
    expect(late.body.error.code).toBe('WRONG_STATUS');

    const audit = await auditFor(order.body.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    const logged = audit.filter((a) => a.action === 'ingredient_order.price');
    expect(logged).toHaveLength(2);
    expect(logged[0]!.before).toMatchObject({ packPrice: 14_000 });
    expect(logged[0]!.after).toMatchObject({ packPrice: 12_000 });
    const ingredientAudit = await auditFor(ingredientId, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(ingredientAudit.filter((a) => a.action === 'ingredient.price_set')).toHaveLength(2);
  });

  it('reminds the admins again at most once an hour while nobody has bought it', async () => {
    const ingredientId = await newIngredient('Sesame');
    const order = await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId, quantity: 1 })
      .expect(201);
    const soon = await api
      .as(w.a.employee, w.a.id)
      .post(`/ingredient-orders/${order.body.id}/remind`)
      .expect(409);
    expect(soon.body.error.code).toBe('REMINDED_RECENTLY');

    // An hour and a bit later.
    const back = new Date(Date.now() - 61 * 60_000);
    await asOwner({ organizationId: w.a.id, userId: w.a.admin.userId }, (tx) =>
      tx.ingredientOrder.update({ where: { id: order.body.id }, data: { createdAt: back } }),
    );
    const reminded = await api
      .as(w.a.employee, w.a.id)
      .post(`/ingredient-orders/${order.body.id}/remind`)
      .expect(200);
    expect(reminded.body).toMatchObject({ remindCount: 1, remindedAt: expect.any(String) });
    await api
      .as(w.a.employee, w.a.id)
      .post(`/ingredient-orders/${order.body.id}/remind`)
      .expect(409);
    const inbox = await api.as(w.a.admin).get('/notifications?unread=true').expect(200);
    expect(
      inbox.body.items.find(
        (n: { type: string; payload: { ingredientOrderId: string } }) =>
          n.type === 'ingredient.reminder' && n.payload.ingredientOrderId === order.body.id,
      ),
    ).toMatchObject({ payload: { ingredient: 'Sesame', count: 1 } });
    const audit = await auditFor(order.body.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toContain('ingredient_order.remind');

    // Bought: no more reminders.
    await api.as(w.a.admin, w.a.id).post(`/ingredient-orders/${order.body.id}/fulfil`).expect(200);
    await api
      .as(w.a.employee, w.a.id)
      .post(`/ingredient-orders/${order.body.id}/remind`)
      .expect(409);
    // Employees still cannot buy.
    const other = await newIngredient('Poppy');
    const o2 = await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId: other, quantity: 1 })
      .expect(201);
    await api.as(w.a.employee, w.a.id).post(`/ingredient-orders/${o2.body.id}/fulfil`).expect(403);
  });
});

describe('ingredient orders (ING-5 to ING-7)', () => {
  it('turns an employee order into an admin task, then fulfils and checks it', async () => {
    const created = await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId: w.a.ingredientId, quantity: 2, note: 'Running low' })
      .expect(201);
    expect(created.body).toMatchObject({
      quantity: 2,
      status: 'requested',
      note: 'Running low',
      requestedBy: { id: w.a.employee.userId },
    });
    expect(created.body).not.toHaveProperty('packPrice');

    const tasks = await api.as(w.a.admin, w.a.id).get('/tasks?type=ingredient_order').expect(200);
    const task = tasks.body.items.find((t: { id: string }) => t.id === created.body.taskId);
    expect(task).toMatchObject({
      title: 'Order 2 packs of Alpha Flour',
      assignee: null,
      ingredientOrderId: created.body.id,
    });

    const adminView = await api
      .as(w.a.admin, w.a.id)
      .get('/ingredient-orders?status=requested')
      .expect(200);
    expect(adminView.body.items[0]).toMatchObject({ id: created.body.id, packPrice: 30_000 });

    await api
      .as(w.a.employee, w.a.id)
      .post(`/ingredient-orders/${created.body.id}/fulfil`)
      .expect(403);
    await api.as(w.a.admin, w.a.id).post(`/ingredient-orders/${created.body.id}/check`).expect(409);
    const fulfilled = await api
      .as(w.a.admin, w.a.id)
      .post(`/ingredient-orders/${created.body.id}/fulfil`)
      .expect(200);
    expect(fulfilled.body).toMatchObject({
      status: 'fulfilled',
      fulfilledBy: { id: w.a.admin.userId },
    });
    const checked = await api
      .as(w.a.admin, w.a.id)
      .post(`/ingredient-orders/${created.body.id}/check`)
      .expect(200);
    expect(checked.body).toMatchObject({ status: 'checked', checkedBy: { id: w.a.admin.userId } });
    const closed = await api.as(w.a.admin, w.a.id).get(`/tasks/${created.body.taskId}`).expect(200);
    expect(closed.body.status).toBe('done');

    const audit = await auditFor(created.body.id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit.map((a) => a.action)).toEqual([
      'ingredient_order.create',
      'ingredient_order.fulfil',
      'ingredient_order.check',
    ]);
    const inbox = await api.as(w.a.employee).get('/notifications?unread=true').expect(200);
    expect(inbox.body.items.map((n: { type: string }) => n.type)).toContain('ingredient.fulfilled');
  });

  it('tells the whole bakery when an order arrived, except the person who checked it (ING-6)', async () => {
    // Decided 2026-12-16 (owner): arrivals matter most to the people who use the ingredients.
    type Notice = { type: string; payload: { ingredientOrderId?: string } };
    const arrived = async (who: typeof w.a.admin, id: string) =>
      ((await api.as(who).get('/notifications').expect(200)).body.items as Notice[]).filter(
        (n) => n.type === 'ingredient.arrived' && n.payload.ingredientOrderId === id,
      );
    const order = async () => {
      const made = await api
        .as(w.a.employee, w.a.id)
        .post('/ingredient-orders')
        .send({ ingredientId: w.a.ingredientId, quantity: 2 })
        .expect(201);
      await api.as(w.a.admin, w.a.id).post(`/ingredient-orders/${made.body.id}/fulfil`).expect(200);
      return made.body.id as string;
    };

    const byEmployee = await order();
    await api.as(w.a.employee, w.a.id).post(`/ingredient-orders/${byEmployee}/check`).expect(200);
    const [toAdmin] = await arrived(w.a.admin, byEmployee);
    expect(toAdmin?.payload).toMatchObject({ ingredientOrderId: byEmployee, quantity: 2 });
    expect(await arrived(w.a.employee, byEmployee)).toHaveLength(0);
    expect(await arrived(w.b.admin, byEmployee)).toHaveLength(0);
    expect(await arrived(w.b.employee, byEmployee)).toHaveLength(0);

    const byAdmin = await order();
    await api.as(w.a.admin, w.a.id).post(`/ingredient-orders/${byAdmin}/check`).expect(200);
    expect(await arrived(w.a.employee, byAdmin)).toHaveLength(1);
    expect(await arrived(w.a.admin, byAdmin)).toHaveLength(0);
  });

  it('keeps the price in force when ordered, even after the price changes', async () => {
    const order = await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId: w.a.ingredientId, quantity: 1 })
      .expect(201);
    await api
      .as(w.a.admin, w.a.id)
      .put(`/ingredients/${w.a.ingredientId}/price`)
      .send({ packPrice: 45_000 })
      .expect(200);
    const list = await api.as(w.a.admin, w.a.id).get('/ingredient-orders').expect(200);
    expect(list.body.items.find((o: { id: string }) => o.id === order.body.id)).toMatchObject({
      packPrice: 30_000,
    });
  });

  it('shows employees every order of their organization and refuses other organizations’ ingredients', async () => {
    // Decided 2026-12-03: so nobody orders twice and whoever receives the goods can check them.
    const all = await api.as(w.a.admin, w.a.id).get('/ingredient-orders').expect(200);
    const seen = await api.as(w.a.employee, w.a.id).get('/ingredient-orders').expect(200);
    expect(seen.body.items.map((o: { id: string }) => o.id)).toEqual(
      all.body.items.map((o: { id: string }) => o.id),
    );
    expect(seen.body.items.every((o: object) => !('packPrice' in o))).toBe(true);
    const other = await api.as(w.b.admin, w.b.id).get('/ingredient-orders').expect(200);
    expect(other.body.items.map((o: { id: string }) => o.id)).not.toContain(all.body.items[0].id);
    await api
      .as(w.a.employee, w.a.id)
      .post('/ingredient-orders')
      .send({ ingredientId: w.b.ingredientId, quantity: 1 })
      .expect(400);
  });

  it('reminds responsible employees once on the ingredient’s ordering day (ING-7)', async () => {
    const now = new Date();
    const res = await api
      .as(w.b.admin, w.b.id)
      .post('/ingredients')
      .send({
        name: 'Butter',
        source: 'Dairy',
        packQuantity: 1,
        packUnit: 'kg',
        orderSchedule: { weekday: weekdayIn(TZ, now), time: '00:00' },
      })
      .expect(201);
    await api
      .as(w.b.admin, w.b.id)
      .put(`/ingredients/${res.body.id}/responsible`)
      .send({ employeeIds: [w.b.employee.userId] })
      .expect(200);
    const jobs = app.get(IngredientOrdersService);
    expect(await jobs.sendDueReminders(now)).toBeGreaterThanOrEqual(1);
    await jobs.sendDueReminders(now);
    const inbox = await api.as(w.b.employee).get('/notifications').expect(200);
    const due = inbox.body.items.filter(
      (n: { type: string; payload: { ingredientId: string } }) =>
        n.type === 'ingredient.due' && n.payload.ingredientId === res.body.id,
    );
    expect(due).toHaveLength(1);
  });
});
