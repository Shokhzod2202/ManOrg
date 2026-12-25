import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../../src/common/time';
import { TelegramGroupsService } from '../../../src/telegram/telegram-groups.service';
import { Api, createTestApp, type Session } from '../../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../../helpers/db';

/**
 * Decided 2026-12-22 (owner): a store connects a Telegram group or topic it shares with one of its
 * Manual suppliers, and the store bot posts its orders for that supplier there.
 */
const STORE_TOKEN = '222222:store-token';
const STORE_SECRET = 'store-webhook-secret-00001';

interface Call {
  method: string;
  token: string;
  body: Record<string, unknown>;
}
let calls: Call[] = [];
let fake: Server;
let app: INestApplication;
let api: Api;
let groups: TelegramGroupsService;
let admin: Session;
let cashier: Session;
let otherAdmin: Session;
let storeId: string;
let otherId: string;
let supplierId: string;
let otherSupplier: string;
let riceItem: string;
let linkId: string;
const store = () => api.as(admin, storeId);
const tomorrow = () => addDays(localDate('Asia/Seoul'), 1);

beforeAll(async () => {
  fake = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '') ?? [];
      calls.push({ method: method ?? '', token: token ?? '', body: raw ? JSON.parse(raw) : {} });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, result: { message_id: calls.length } }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  const port = (fake.address() as AddressInfo).port;
  await resetDatabase();
  app = await createTestApp({
    TELEGRAM_STORE_BOT_TOKEN: STORE_TOKEN,
    TELEGRAM_STORE_WEBHOOK_SECRET: STORE_SECRET,
    TELEGRAM_API_URL: `http://127.0.0.1:${port}`,
    STORE_APP_URL: 'https://haydar.store/store',
  });
  api = new Api(app);
  groups = app.get(TelegramGroupsService);
  admin = await api.register('Store Admin');
  otherAdmin = await api.register('Other Admin');
  storeId = await api.createOrganization(admin, 'Halal Mart', 'contractor');
  otherId = await api.createOrganization(otherAdmin, 'Other Mart', 'contractor');
  cashier = await api.hireEmployee(storeId, admin, 'Cashier');
  supplierId = (
    await store().post('/market/custom-suppliers').send({ name: 'KB Halal' }).expect(201)
  ).body.id;
  otherSupplier = (
    await api
      .as(otherAdmin, otherId)
      .post('/market/custom-suppliers')
      .send({ name: 'Other KB' })
      .expect(201)
  ).body.id;
  const product = (
    await store().post('/market/products').send({ name: 'Basmati rice 5 kg' }).expect(201)
  ).body.id;
  riceItem = (
    await store()
      .post(`/market/custom-suppliers/${supplierId}/items`)
      .send({ productId: product, price: 52_000 })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app.close();
  await new Promise((r) => fake.close(r));
  await disconnectDatabases();
});

beforeEach(() => {
  calls = [];
});

const sent = () => calls.filter((c) => c.token === STORE_TOKEN && c.method === 'sendMessage');

function storeHook(update: object) {
  return api.http
    .post('/api/v1/telegram/store-webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', STORE_SECRET)
    .send({ update_id: 1, ...update })
    .expect(200);
}

const chats = async () =>
  (await store().get(`/market/custom-suppliers/${supplierId}/telegram`).expect(200)).body as {
    available: boolean;
    botUsername: string;
    items: { id: string; title: string; topic: boolean; locale: string; version: number }[];
  };

describe("a Manual supplier's Telegram group", () => {
  it('connects a group topic with a one-time code', async () => {
    expect(await chats()).toMatchObject({ available: true, items: [] });
    const code = (
      await store().post(`/market/custom-suppliers/${supplierId}/telegram/codes`).expect(201)
    ).body as { command: string; addToGroupUrl: string };
    expect(code.addToGroupUrl).toMatch(/^https:\/\/t\.me\/Haydar_store_bot\?startgroup=/);
    await storeHook({
      message: {
        message_id: 5,
        message_thread_id: 12,
        is_topic_message: true,
        text: code.command,
        chat: { id: -100_700, type: 'supergroup', title: 'KB orders', is_forum: true },
        from: { id: 42, username: 'kb_owner' },
      },
    });
    expect(sent().at(-1)?.body.text).toContain('Halal Mart');
    expect(sent().at(-1)?.body.text).toContain('KB Halal');
    const list = await chats();
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ title: 'KB orders', topic: true });
    linkId = list.items[0]!.id;
    // A second use of the code does nothing.
    await storeHook({
      message: {
        message_id: 6,
        text: code.command,
        chat: { id: -100_701, type: 'supergroup', title: 'Other group' },
        from: { id: 42 },
      },
    });
    expect((await chats()).items).toHaveLength(1);
  });

  it('posts a placed, changed and cancelled order there, with the order link', async () => {
    const placed = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: tomorrow(), note: 'Back door', lines: [{ itemId: riceItem, quantity: 3 }] })
      .expect(201);
    expect(await groups.sendPosts()).toBe(1);
    const post = sent().at(-1)!;
    expect(String(post.body.chat_id)).toBe('-100700');
    expect(post.body.message_thread_id).toBe(12);
    expect(post.body.text).toContain('New order <b>#1</b>');
    expect(post.body.text).toContain('Basmati rice 5 kg — <b>3</b>');
    expect(post.body.text).toContain('Back door');
    const button = (post.body.reply_markup as { inline_keyboard: { url: string }[][] })
      .inline_keyboard[0]![0]!;
    // The order page opens in the group's language (decided 2026-12-26).
    expect(button.url).toMatch(/^https:\/\/haydar\.store\/store\/o\/[^?]+\?lang=en$/);

    const id = placed.body.id as string;
    const v = placed.body.version as number;
    const changed = await store()
      .patch(`/market/custom-supplier-orders/${id}`)
      .set('If-Match', String(v))
      .send({ lines: [{ itemId: riceItem, quantity: 5 }] })
      .expect(200);
    expect(await groups.sendPosts()).toBe(1);
    expect(sent().at(-1)!.body.text).toContain('was changed');
    expect(sent().at(-1)!.body.text).toContain('<b>5</b>');
    await store()
      .patch(`/market/custom-supplier-orders/${id}`)
      .set('If-Match', String(changed.body.version))
      .send({ cancelled: true })
      .expect(200);
    expect(await groups.sendPosts()).toBe(1);
    expect(sent().at(-1)!.body.text).toContain('was cancelled');
  });

  it('has its own language, changed at any time and audited (decided 2026-12-26)', async () => {
    const before = (await chats()).items[0]!;
    // Connected without a choice: the language of the admin who made the code.
    expect(before).toMatchObject({ locale: 'en', version: 1 });
    const url = `/market/custom-suppliers/${supplierId}/telegram/${linkId}`;
    const saved = await store().patch(url).send({ version: 1, locale: 'ru' }).expect(200);
    expect(saved.body).toEqual({ id: linkId, locale: 'ru', version: 2 });
    // The chat is not told; only the next order is in Russian.
    expect(sent()).toEqual([]);
    const placed = await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: tomorrow(), lines: [{ itemId: riceItem, quantity: 2 }] })
      .expect(201);
    expect(await groups.sendPosts()).toBe(1);
    const post = sent().at(-1)!;
    expect(post.body.text).toContain('Новый заказ');
    // What the store typed stays as typed.
    expect(post.body.text).toContain('Basmati rice 5 kg — <b>2</b>');
    const button = (
      post.body.reply_markup as { inline_keyboard: { text: string; url: string }[][] }
    ).inline_keyboard[0]![0]!;
    expect(button.text).not.toBe('Open the order');
    expect(button.url).toMatch(/\?lang=ru$/);
    await store()
      .patch(`/market/custom-supplier-orders/${placed.body.id}`)
      .set('If-Match', String(placed.body.version))
      .send({ cancelled: true })
      .expect(200);
    await groups.sendPosts();

    // An old version, a language the app does not have, or a missing one.
    await store().patch(url).send({ version: 1, locale: 'uz' }).expect(409);
    await store().patch(url).send({ version: 2, locale: 'fr' }).expect(400);
    await store().patch(url).send({ version: 2 }).expect(400);
    await store()
      .post(`/market/custom-suppliers/${supplierId}/telegram/codes`)
      .send({ locale: 'fr' })
      .expect(400);
    const audit = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.auditLog.findMany({ where: { entityId: linkId, action: 'telegram_group.update' } }),
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: admin.userId,
      before: { locale: 'en' },
      after: { locale: 'ru' },
    });
  });

  it('a second group of the same supplier is connected in its own language', async () => {
    const code = (
      await store()
        .post(`/market/custom-suppliers/${supplierId}/telegram/codes`)
        .send({ locale: 'ko' })
        .expect(201)
    ).body as { command: string };
    await storeHook({
      message: {
        message_id: 7,
        text: code.command,
        chat: { id: -100_800, type: 'supergroup', title: 'KB Korea' },
        from: { id: 42 },
      },
    });
    // The bot's first message there is already in Korean.
    expect(sent().at(-1)?.body.text).toContain(
      '이 매장이 이 공급업체에 넣는 주문이 여기에 게시됩니다.',
    );
    const list = (await chats()).items;
    expect(list.map((c) => [c.title, c.locale])).toEqual([
      ['KB Korea', 'ko'],
      ['KB orders', 'ru'],
    ]);
    await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: tomorrow(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(201);
    expect(await groups.sendPosts()).toBe(2);
    const texts = new Map(sent().map((c) => [String(c.body.chat_id), String(c.body.text)]));
    expect(texts.get('-100700')).toContain('Новый заказ');
    expect(texts.get('-100800')).toContain('새 주문');
    await store()
      .post(`/market/custom-suppliers/${supplierId}/telegram/${list[0]!.id}/disconnect`)
      .expect(204);
  });

  it('keeps permissions and other stores out', async () => {
    await api
      .as(cashier, storeId)
      .get(`/market/custom-suppliers/${supplierId}/telegram`)
      .expect(403);
    await api
      .as(cashier, storeId)
      .post(`/market/custom-suppliers/${supplierId}/telegram/codes`)
      .expect(403);
    // Another store cannot see, code or disconnect this supplier's chats.
    const other = () => api.as(otherAdmin, otherId);
    await other().get(`/market/custom-suppliers/${supplierId}/telegram`).expect(404);
    await other().post(`/market/custom-suppliers/${supplierId}/telegram/codes`).expect(404);
    await other()
      .post(`/market/custom-suppliers/${otherSupplier}/telegram/${linkId}/disconnect`)
      .expect(404);
    for (const supplier of [supplierId, otherSupplier])
      await other()
        .patch(`/market/custom-suppliers/${supplier}/telegram/${linkId}`)
        .send({ version: 2, locale: 'uz' })
        .expect(404);
    await api
      .as(cashier, storeId)
      .patch(`/market/custom-suppliers/${supplierId}/telegram/${linkId}`)
      .send({ version: 2, locale: 'uz' })
      .expect(403);
    await store().get('/market/custom-suppliers/not-a-uuid/telegram').expect(400);
    // The other store's own supplier has no chats.
    const mine = await other()
      .get(`/market/custom-suppliers/${otherSupplier}/telegram`)
      .expect(200);
    expect(mine.body.items).toEqual([]);
  });

  it('stops posting once disconnected, and audits it', async () => {
    await store()
      .post(`/market/custom-suppliers/${supplierId}/telegram/${linkId}/disconnect`)
      .expect(204);
    expect(sent().at(-1)?.body.text).toContain('Этот чат отключён от Haydar');
    expect((await chats()).items).toEqual([]);
    await store()
      .post(`/market/custom-suppliers/${supplierId}/orders`)
      .send({ pickupOn: tomorrow(), lines: [{ itemId: riceItem, quantity: 1 }] })
      .expect(201);
    expect(await groups.sendPosts()).toBe(0);
    const actions = await asOwner({ organizationId: storeId, userId: null }, (tx) =>
      tx.auditLog.findMany({
        where: { organizationId: storeId, action: { startsWith: 'telegram_group.' } },
        select: { action: true },
      }),
    );
    expect(actions.map((a) => a.action).sort()).toEqual([
      'telegram_group.code',
      'telegram_group.code',
      'telegram_group.connect',
      'telegram_group.connect',
      'telegram_group.disconnect',
      'telegram_group.disconnect',
      'telegram_group.update',
    ]);
  });
});
