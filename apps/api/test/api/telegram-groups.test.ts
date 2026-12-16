import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addDays, localDate } from '../../src/common/time';
import { TelegramGroupsService } from '../../src/telegram/telegram-groups.service';
import { Api, auditFor, createProduct, createTestApp, type Session } from '../helpers/app';
import { disconnectDatabases, resetDatabase } from '../helpers/db';
import { buildWorld, type World } from '../helpers/world';

/** Decided 2026-12-03: the bot in Telegram groups and topics. */
const SECRET = 'webhook-secret-for-tests-0002';
const BOT = 'haydar_inc_bot';

interface Call {
  method: string;
  body: Record<string, unknown>;
}
let calls: Call[] = [];
let failWith: { status: number; description: string } | null = null;
let fake: Server;
/** Stand-in for the AI model: reads the catalogue from the prompt and answers like the model. */
let llmServer: Server;
let llmFails = false;
let llmCalls = 0;
let app: INestApplication;
let api: Api;
let groups: TelegramGroupsService;
let w: World;
let update = 100;

const GROUP = -1001234;
const TOPIC = 77;
const CAFE_TG = 5001;
const STRANGER_TG = 5002;
const EMPLOYEE_TG = 5003;
const tomorrow = () => addDays(localDate('Asia/Seoul'), 1);

beforeAll(async () => {
  fake = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const [, , method] = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '') ?? [];
      calls.push({ method: method ?? '', body: raw ? JSON.parse(raw) : {} });
      res.setHeader('content-type', 'application/json');
      if (failWith && method === 'sendMessage') {
        res.statusCode = failWith.status;
        res.end(JSON.stringify({ ok: false, description: failWith.description }));
        return;
      }
      res.end(JSON.stringify({ ok: true, result: { message_id: 1000 + calls.length } }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  llmServer = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      llmCalls += 1;
      res.setHeader('content-type', 'application/json');
      if (llmFails) {
        res.statusCode = 400;
        res.end(
          JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'x' } }),
        );
        return;
      }
      const body = JSON.parse(raw) as {
        model: string;
        system: string;
        messages: { content: { text: string }[] }[];
      };
      const text = body.messages[0]!.content[0]!.text;
      const number = (name: string) =>
        Number(new RegExp(`^(\\d+): ${name}$`, 'm').exec(body.system)?.[1] ?? 0);
      const isOrder = /non/i.test(text);
      const input = {
        is_order: isOrder,
        delivery_date: /\d{4}-\d{2}-\d{2}/.exec(text)?.[0] ?? null,
        lines: isOrder
          ? [
              { product: number('Non 1kg'), quantity: 50, written: 'Non 1kg - 50' },
              { product: number('Non 900g'), quantity: 36, written: 'Non 900g 3 ta (12 talik)' },
            ]
          : [],
        not_found: isOrder ? ['Pitsa'] : [],
        note: isOrder ? 'Ertalab 7 gacha olib keling' : null,
      };
      res.end(
        JSON.stringify({
          id: 'msg',
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [{ type: 'tool_use', id: `toolu_${llmCalls}`, name: 'record_order', input }],
          stop_reason: 'tool_use',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 10 },
        }),
      );
    });
  });
  await new Promise<void>((r) => llmServer.listen(0, '127.0.0.1', r));
  await resetDatabase();
  app = await createTestApp({
    LLM_PROVIDER: 'anthropic',
    LLM_API_KEY: 'test-key',
    LLM_BASE_URL: `http://127.0.0.1:${(llmServer.address() as AddressInfo).port}`,
    TELEGRAM_BOT_TOKEN: '123456:test-token',
    TELEGRAM_API_URL: `http://127.0.0.1:${(fake.address() as AddressInfo).port}`,
    TELEGRAM_WEBHOOK_SECRET: SECRET,
  });
  api = new Api(app);
  groups = app.get(TelegramGroupsService);
  w = await buildWorld(api);
  // The cafe's admin and a bakery employee connect their own Telegram in Settings.
  await connectPerson(w.contractor.admin, CAFE_TG);
  await connectPerson(w.a.employee, EMPLOYEE_TG);
  for (const name of ['Non 1kg', 'Non 900g'])
    await createProduct(api, w.a.admin, w.a.id, w.a.ingredientId, name);
});

afterAll(async () => {
  await app.close();
  await new Promise((r) => fake.close(r));
  await new Promise((r) => llmServer.close(r));
  await disconnectDatabases();
});

beforeEach(() => {
  calls = [];
  failWith = null;
  llmFails = false;
  llmCalls = 0;
});

const sent = () => calls.filter((c) => c.method === 'sendMessage');
const lastText = () => String(sent().at(-1)?.body.text ?? '');
const admin = () => api.as(w.a.admin, w.a.id);

function hook(body: object) {
  return api.http
    .post('/api/v1/telegram/webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', SECRET)
    .send({ update_id: ++update, ...body })
    .expect(200);
}

function say(text: string, fromId: number, topic: number | null = TOPIC) {
  return hook({
    message: {
      message_id: ++update,
      text,
      chat: { id: GROUP, type: 'supergroup', title: 'Cafe orders' },
      from: { id: fromId, username: `u${fromId}` },
      ...(topic ? { message_thread_id: topic, is_topic_message: true } : {}),
    },
  });
}

function press(data: string, fromId: number) {
  return hook({
    callback_query: {
      id: `cb${++update}`,
      data,
      from: { id: fromId },
      message: { message_id: 1, chat: { id: GROUP } },
    },
  });
}

async function connectPerson(person: Session, chatId: number) {
  const link = await api.as(person).post('/me/telegram/link').expect(201);
  const code = new URL(link.body.url).searchParams.get('start');
  await hook({
    message: { message_id: 1, text: `/start ${code}`, chat: { id: chatId, type: 'private' } },
  });
}

async function newCode(contractorId: string | null) {
  const res = await admin().post('/telegram-groups/codes').send({ contractorId }).expect(201);
  return res.body as { code: string; command: string; addToGroupUrl: string };
}

let topicLinkId: string;

describe('connecting a group or topic', () => {
  it('gives provider admins a one-time code; others may not', async () => {
    const res = await newCode(w.contractor.id);
    expect(res.code).toMatch(/^[\w-]{46}$/);
    expect(res.command).toBe(`/connect@${BOT} ${res.code}`);
    expect(res.addToGroupUrl).toBe(`https://t.me/${BOT}?startgroup=${res.code}`);
    await api
      .as(w.a.employee, w.a.id)
      .post('/telegram-groups/codes')
      .send({ contractorId: null })
      .expect(403);
    await api
      .as(w.contractor.admin, w.contractor.id)
      .post('/telegram-groups/codes')
      .send({ contractorId: null })
      .expect(403);
    // Only an approved contractor of this provider.
    await admin()
      .post('/telegram-groups/codes')
      .send({ contractorId: w.pendingContractor.id })
      .expect(404);
  });

  it('connects the topic where /connect is sent, once, and audits it', async () => {
    const { code } = await newCode(w.contractor.id);
    await say(`/connect@${BOT} ${code}`, STRANGER_TG);
    expect(sent().at(-1)?.body).toMatchObject({ chat_id: String(GROUP), message_thread_id: TOPIC });
    expect(lastText()).toContain('Connected to <b>Alpha Bakery</b> for <b>Corner Cafe</b>');

    const list = await admin().get('/telegram-groups').expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({
        title: 'Cafe orders',
        topic: true,
        contractor: { id: w.contractor.id, name: 'Corner Cafe' },
      }),
    ]);
    topicLinkId = list.body.items[0].id;
    const audit = await auditFor(topicLinkId, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toEqual(['telegram_group.connect']);

    await say(`/connect ${code}`, STRANGER_TG, 99);
    expect(lastText()).toContain('expired');
    expect((await admin().get('/telegram-groups').expect(200)).body.items).toHaveLength(1);
  });

  it('keeps other providers out', async () => {
    const other = await api.as(w.b.admin, w.b.id).get('/telegram-groups').expect(200);
    expect(other.body.items).toEqual([]);
    await api.as(w.b.admin, w.b.id).delete(`/telegram-groups/${topicLinkId}`).expect(404);
  });
});

describe('orders typed in the topic', () => {
  it('asks people the bot does not know to connect their Telegram first', async () => {
    await say('/order\nAlpha Bread 5', STRANGER_TG);
    expect(lastText()).toContain('Connect Telegram');
    await say('/order\nAlpha Bread 5', EMPLOYEE_TG);
    expect(lastText()).toContain('does not take your orders');
  });

  it('lists what it could not read and orders nothing', async () => {
    await say('/order\nAlpha Bread 5\nCake 2', CAFE_TG);
    expect(lastText()).toContain('Not found: Cake');
    expect(lastText()).toContain('Alpha Bread');
    expect(sent().at(-1)?.body.reply_markup).toBeUndefined();
  });

  it('shows the order and places it only when its sender presses Confirm', async () => {
    await say(`/order ${tomorrow()}\nalpha bread 12`, CAFE_TG);
    const preview = sent().at(-1)!;
    expect(preview.body.message_thread_id).toBe(TOPIC);
    expect(String(preview.body.text)).toContain(`Order for ${tomorrow()}`);
    expect(String(preview.body.text)).toContain('Alpha Bread × <b>12</b>');
    const buttons = (
      preview.body.reply_markup as { inline_keyboard: { callback_data: string }[][] }
    ).inline_keyboard[0]!;
    const confirm = buttons[0]!.callback_data;
    expect(confirm).toMatch(/^y:[\w-]{44}$/);

    // Nothing is placed before Confirm, and nobody else can confirm.
    const before = await api
      .as(w.contractor.admin, w.contractor.id)
      .get(`/orders?from=${tomorrow()}&to=${tomorrow()}`)
      .expect(200);
    expect(before.body.items).toHaveLength(0);
    await press(confirm, EMPLOYEE_TG);
    expect(calls.at(-1)).toMatchObject({
      method: 'answerCallbackQuery',
      body: { show_alert: true },
    });

    await press(confirm, CAFE_TG);
    const edit = calls.find((c) => c.method === 'editMessageText')!;
    expect(String(edit.body.text)).toContain(`Order placed for ${tomorrow()}`);
    expect(String(edit.body.text)).not.toContain('Grok Bot:');
    const after = await api
      .as(w.contractor.admin, w.contractor.id)
      .get(`/orders?from=${tomorrow()}&to=${tomorrow()}`)
      .expect(200);
    expect(after.body.items).toEqual([
      expect.objectContaining({
        lines: [expect.objectContaining({ productId: w.a.productId, quantity: 12 })],
      }),
    ]);
    // Placed as that person, through the usual rules: audited as order.place.
    const audit = await auditFor(after.body.items[0].id, {
      organizationId: w.a.id,
      userId: w.a.admin.userId,
    });
    expect(audit[0]).toMatchObject({ action: 'order.place', actorId: w.contractor.admin.userId });

    // A second press does nothing.
    calls = [];
    await press(confirm, CAFE_TG);
    expect(calls.filter((c) => c.method === 'editMessageText')).toHaveLength(0);
  });

  it('refuses a second order for the same day with the app’s rule', async () => {
    await say(`/order ${tomorrow()}\nAlpha Bread 3`, CAFE_TG);
    const markup = sent().at(-1)!.body.reply_markup as {
      inline_keyboard: { callback_data: string }[][];
    };
    await press(markup.inline_keyboard[0]![0]!.callback_data, CAFE_TG);
    const edit = calls.filter((c) => c.method === 'editMessageText').at(-1)!;
    expect(String(edit.body.text)).toContain('already an order');
  });

  it('cancels with Cancel', async () => {
    await say(`/order ${addDays(tomorrow(), 1)}\nAlpha Bread 3`, CAFE_TG);
    const markup = sent().at(-1)!.body.reply_markup as {
      inline_keyboard: { callback_data: string }[][];
    };
    await press(markup.inline_keyboard[0]![1]!.callback_data, CAFE_TG);
    const edit = calls.filter((c) => c.method === 'editMessageText').at(-1)!;
    expect(String(edit.body.text)).toContain('cancelled');
  });
});

describe('orders written as usual, without /order', () => {
  const day = () => addDays(tomorrow(), 6);
  const message = () =>
    `Vaalaykum assalom.\n${day()}\n\nNon 1kg - 50\nNon 900g 3 ta (12 talik)\nPitsa-0\nErtalab 7 gacha olib keling`;

  it('says nothing to chat, to messages without numbers, or to people who cannot order', async () => {
    await say('Assalomu alaykum, aka zakaz tashlab yuborolasizlarmi', CAFE_TG);
    await say('Non 1kg 50', STRANGER_TG);
    await say('Non 1kg 50', EMPLOYEE_TG);
    expect(sent()).toHaveLength(0);
    expect(llmCalls).toBe(0);
    // The model decides a message with numbers is chat: still no answer.
    await say('Soat 7 da kelaman, 2 ta mashina', CAFE_TG);
    expect(llmCalls).toBe(1);
    expect(sent()).toHaveLength(0);
  });

  it('reads an order list with the model and asks to confirm it, with the note', async () => {
    await say(message(), CAFE_TG);
    expect(calls.some((c) => c.method === 'sendChatAction')).toBe(true);
    const preview = sent().at(-1)!;
    const text = String(preview.body.text);
    expect(text).toContain(`Order for ${day()}`);
    expect(text).toContain('Non 1kg × <b>50</b>');
    expect(text).toContain('Non 900g × <b>36</b>');
    expect(text).toContain('not ordered: Pitsa');
    expect(text).toContain('📝 Ertalab 7 gacha olib keling');
    const markup = preview.body.reply_markup as { inline_keyboard: { callback_data: string }[][] };
    await press(markup.inline_keyboard[0]![0]!.callback_data, CAFE_TG);
    const edit = calls.filter((c) => c.method === 'editMessageText').at(-1)!;
    expect(String(edit.body.text)).toContain(`Order placed for ${day()}`);
    expect(String(edit.body.text)).toContain('📝 Ertalab 7 gacha olib keling');
    const placed = await api
      .as(w.contractor.admin, w.contractor.id)
      .get(`/orders?from=${day()}&to=${day()}`)
      .expect(200);
    expect(placed.body.items[0].lines.map((l: { quantity: number }) => l.quantity).sort()).toEqual([
      36, 50,
    ]);
  });

  it('falls back to plain lines when the model fails', async () => {
    llmFails = true;
    await say(`${addDays(day(), 1)}\nNon 1kg - 7\nAlpha Bread 3`, CAFE_TG);
    const text = String(sent().at(-1)?.body.text);
    expect(text).toContain('Non 1kg × <b>7</b>');
    expect(text).toContain('Alpha Bread × <b>3</b>');
  });
});

describe('delivery posts', () => {
  it('posts completed, confirmed and corrected deliveries to the connected topics', async () => {
    // A group-wide connection for every contractor's deliveries, too.
    const { code } = await newCode(null);
    await say(`/connect ${code}`, STRANGER_TG, null);
    calls = [];

    const saved = await admin()
      .put(`/deliveries/${w.contractor.id}/${tomorrow()}`)
      .send({ lines: [{ productId: w.a.productId, deliveredQuantity: 10 }] })
      .expect(200);
    await admin().post(`/deliveries/${saved.body.id}/complete`).expect(200);
    expect(await groups.sendPosts()).toBe(2);
    const posts = sent();
    expect(posts.map((p) => p.body.message_thread_id ?? null).sort()).toEqual([TOPIC, null].sort());
    expect(String(posts[0]!.body.text)).toContain('Delivery completed');
    expect(String(posts[0]!.body.text)).not.toContain('Grok Bot:');
    expect(String(posts[0]!.body.text)).toContain('Alpha Bread: <b>10</b> of 12 ordered (−2)');
    expect(await groups.sendPosts()).toBe(0);

    calls = [];
    await api
      .as(w.contractor.admin, w.contractor.id)
      .post(`/deliveries/${saved.body.id}/change-requests`)
      .send({ lines: [{ productId: w.a.productId, deliveredQuantity: 8 }], reason: 'Two short' })
      .expect(201);
    expect(await groups.sendPosts()).toBe(2);
    expect(String(sent()[0]!.body.text)).toContain('Alpha Bread: 10 → <b>8</b>');
  });

  it('stops posting where the admin disconnected or the bot was removed', async () => {
    await admin().delete(`/telegram-groups/${topicLinkId}`).expect(204);
    await admin().delete(`/telegram-groups/${topicLinkId}`).expect(404);
    const audit = await auditFor(topicLinkId, { organizationId: w.a.id, userId: w.a.admin.userId });
    expect(audit.map((a) => a.action)).toContain('telegram_group.disconnect');

    await say('/order\nAlpha Bread 1', CAFE_TG);
    // A chat for all contractors gets delivery posts only; it takes no orders.
    expect(lastText()).toContain('does not take your orders');

    calls = [];
    const day = addDays(tomorrow(), 3);
    const saved = await admin()
      .put(`/deliveries/${w.contractor.id}/${day}`)
      .send({ lines: [{ productId: w.a.productId, deliveredQuantity: 1 }] })
      .expect(200);
    await admin().post(`/deliveries/${saved.body.id}/complete`).expect(200);
    failWith = { status: 403, description: 'Forbidden: bot was kicked from the supergroup chat' };
    expect(await groups.sendPosts()).toBe(0);
    const list = await admin().get('/telegram-groups').expect(200);
    expect(list.body.items).toEqual([]);
  });
});
