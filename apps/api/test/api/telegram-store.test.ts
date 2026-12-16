import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { envIssues } from '../../src/config/env';
import { TelegramService } from '../../src/telegram/telegram.service';
import { Api, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-10 (Shokhzod): a second bot (@Haydar_store_bot) for stores, distributors and
 * their clients. The bakery bot keeps bakery notices; each notice goes out on one bot only.
 */
const BAKERY_TOKEN = '111111:bakery-token';
const STORE_TOKEN = '222222:store-token';
const BAKERY_SECRET = 'bakery-webhook-secret-0001';
const STORE_SECRET = 'store-webhook-secret-00001';

interface Call {
  method: string;
  token: string;
  body: Record<string, unknown>;
}
let calls: Call[] = [];
let failFor: { token: string; status: number; description: string } | null = null;
let fake: Server;
let port = 0;

let app: INestApplication;
let api: Api;
let telegram: TelegramService;
let bakeryOwner: Session;
let storeOwner: Session;
let bakeryId: string;
let storeId: string;
let chat = 50_000;

const base = () => ({
  TELEGRAM_BOT_TOKEN: BAKERY_TOKEN,
  TELEGRAM_WEBHOOK_SECRET: BAKERY_SECRET,
  TELEGRAM_STORE_BOT_TOKEN: STORE_TOKEN,
  TELEGRAM_STORE_WEBHOOK_SECRET: STORE_SECRET,
  TELEGRAM_API_URL: `http://127.0.0.1:${port}`,
  WEB_APP_URL: 'https://app.example.com',
  STORE_APP_URL: 'https://haydar.store/store',
  CLIENT_APP_URL: 'https://haydar.store/client',
});

beforeAll(async () => {
  fake = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '') ?? [];
      calls.push({ method: method ?? '', token: token ?? '', body: raw ? JSON.parse(raw) : {} });
      res.setHeader('content-type', 'application/json');
      if (failFor && failFor.token === token && method === 'sendMessage') {
        res.statusCode = failFor.status;
        res.end(
          JSON.stringify({
            ok: false,
            error_code: failFor.status,
            description: failFor.description,
          }),
        );
        return;
      }
      res.end(JSON.stringify({ ok: true, result: { message_id: calls.length } }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  port = (fake.address() as AddressInfo).port;

  await resetDatabase();
  app = await createTestApp({ ...base(), STORE_NOTICES_FALLBACK_TO_BAKERY_BOT: 'false' });
  api = new Api(app);
  telegram = app.get(TelegramService);
  bakeryOwner = await api.register('Bakery Owner');
  bakeryId = await api.createOrganization(bakeryOwner, 'Tg Bakery Co', 'provider');
  storeOwner = await api.register('Store Owner');
  storeId = await api.createOrganization(storeOwner, 'Tg Corner Store', 'contractor');
});

afterAll(async () => {
  await app.close();
  await new Promise((r) => fake.close(r));
  await disconnectDatabases();
});

beforeEach(() => {
  calls = [];
  failFor = null;
});

const sent = () => calls.filter((c) => c.method === 'sendMessage');

function hook(path: 'webhook' | 'store-webhook', secret: string, text: string, chatId: number) {
  return api.http
    .post(`/api/v1/telegram/${path}`)
    .set('X-Telegram-Bot-Api-Secret-Token', secret)
    .send({
      update_id: 1,
      message: {
        text,
        chat: { id: chatId, type: 'private' },
        from: { username: 'someone', language_code: 'en' },
      },
    });
}

async function connectStore(session: Session, a = api): Promise<number> {
  chat += 1;
  const link = await a.as(session).post('/me/telegram/store/link').expect(201);
  expect(link.body.url).toMatch(/^https:\/\/t\.me\/Haydar_store_bot\?start=[\w-]{20,64}$/);
  const code = new URL(link.body.url).searchParams.get('start');
  await hook('store-webhook', STORE_SECRET, `/start ${code}`, chat).expect(200);
  return chat;
}

async function connectBakery(session: Session, a = api): Promise<number> {
  chat += 1;
  const link = await a.as(session).post('/me/telegram/link').expect(201);
  const code = new URL(link.body.url).searchParams.get('start');
  await hook('webhook', BAKERY_SECRET, `/start ${code}`, chat).expect(200);
  return chat;
}

/** A notice as the services write it, for one person in one organization. */
function notice(userId: string, organizationId: string | null, type: string, payload = {}) {
  return asOwner({ organizationId, userId }, (tx) =>
    tx.notification.create({ data: { userId, organizationId, type, payload } }),
  );
}

const telegramSentAt = (n: { id: string; userId: string; organizationId: string | null }) =>
  asOwner(
    { organizationId: n.organizationId, userId: n.userId },
    async (tx) => (await tx.notification.findUniqueOrThrow({ where: { id: n.id } })).telegramSentAt,
  );

describe('Store bot configuration', () => {
  it('needs the token and the secret together, and treats empty values as unset', () => {
    const ok = {
      DATABASE_URL: 'postgres://x',
      JWT_ACCESS_SECRET: 'a'.repeat(16),
      JWT_REFRESH_SECRET: 'b'.repeat(16),
    };
    expect(envIssues(ok)).toEqual([]);
    // docker compose `${VAR:-}` gives empty strings: exactly as today.
    expect(
      envIssues({
        ...ok,
        TELEGRAM_STORE_BOT_TOKEN: '',
        TELEGRAM_STORE_WEBHOOK_SECRET: '',
        TELEGRAM_STORE_BOT_USERNAME: '',
      }),
    ).toEqual([]);
    expect(envIssues({ ...ok, TELEGRAM_STORE_WEBHOOK_SECRET: STORE_SECRET })).toContain(
      'TELEGRAM_STORE_BOT_TOKEN',
    );
    expect(envIssues({ ...ok, TELEGRAM_STORE_BOT_TOKEN: STORE_TOKEN })).toContain(
      'TELEGRAM_STORE_WEBHOOK_SECRET',
    );
    expect(
      envIssues({ ...ok, TELEGRAM_STORE_BOT_TOKEN: STORE_TOKEN, TELEGRAM_POLLING: 'true' }),
    ).toEqual([]);
  });
});

describe('Store bot (decided 2026-12-10)', () => {
  it('links through its own endpoints and bot, and audits it', async () => {
    const status = await api.as(storeOwner).get('/me/telegram/store').expect(200);
    expect(status.body).toMatchObject({
      available: true,
      connected: false,
      botUsername: 'Haydar_store_bot',
    });
    const chatId = await connectStore(storeOwner);
    const reply = sent().at(-1)!;
    expect(reply.token).toBe(STORE_TOKEN);
    expect(reply.body.chat_id).toBe(String(chatId));
    expect(String(reply.body.text)).toContain('Connected to Haydar as <b>Store Owner</b>');
    expect((await api.as(storeOwner).get('/me/telegram/store').expect(200)).body).toMatchObject({
      connected: true,
      username: 'someone',
    });
    // The bakery link is separate.
    expect((await api.as(storeOwner).get('/me/telegram').expect(200)).body.connected).toBe(false);
    const audit = await asOwner({ organizationId: null, userId: storeOwner.userId }, (tx) =>
      tx.auditLog.findMany({
        where: { actorId: storeOwner.userId, entity: 'telegram_store_link' },
      }),
    );
    expect(audit.map((a) => a.action)).toContain('telegram.connect');
  });

  it('checks the store webhook secret, and does not take the bakery one', async () => {
    await hook('store-webhook', 'wrong-secret-wrong-secret-00', 'hi', 1).expect(401);
    await hook('store-webhook', BAKERY_SECRET, 'hi', 1).expect(401);
    await hook('webhook', STORE_SECRET, 'hi', 1).expect(401);
    await hook('store-webhook', STORE_SECRET, 'hi', 1).expect(200);
    const help = sent().at(-1)!;
    expect(help.token).toBe(STORE_TOKEN);
    // Help on the store bot carries a button to the store app.
    expect(help.body.reply_markup).toMatchObject({
      inline_keyboard: [[{ text: 'Open Haydar', url: 'https://haydar.store/store' }]],
    });
  });

  it('uses a code once, only on its own bot, and not after it expires', async () => {
    const person = await api.register('Code Person');
    const link = await api.as(person).post('/me/telegram/store/link').expect(201);
    const code = new URL(link.body.url).searchParams.get('start')!;
    // A store code on the bakery bot does not connect anything.
    await hook('webhook', BAKERY_SECRET, `/start ${code}`, 61_001).expect(200);
    expect(String(sent().at(-1)?.body.text)).toContain('This link has expired');
    expect((await api.as(person).get('/me/telegram').expect(200)).body.connected).toBe(false);

    await hook('store-webhook', STORE_SECRET, `/start ${code}`, 61_002).expect(200);
    expect((await api.as(person).get('/me/telegram/store').expect(200)).body.connected).toBe(true);
    await hook('store-webhook', STORE_SECRET, `/start ${code}`, 61_003).expect(200);
    expect(String(sent().at(-1)?.body.text)).toMatch(/expired|already used/);

    const late = await api.as(person).post('/me/telegram/store/link').expect(201);
    const lateCode = new URL(late.body.url).searchParams.get('start')!;
    await asOwner({ organizationId: null, userId: person.userId }, (tx) =>
      tx.telegramLinkCode.updateMany({
        where: { userId: person.userId, usedAt: null, bot: 'store' },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    await hook('store-webhook', STORE_SECRET, `/start ${lateCode}`, 61_004).expect(200);
    expect(String(sent().at(-1)?.body.text)).toContain('This link has expired');
  });

  it('answers in the person’s language', async () => {
    const person = await api.register('Ko Person');
    await asOwner({ organizationId: null, userId: person.userId }, (tx) =>
      tx.user.update({ where: { id: person.userId }, data: { locale: 'ko' } }),
    );
    const chatId = await connectStore(person);
    expect(String(sent().at(-1)?.body.text)).toContain('Haydar에 연결되었습니다');
    calls = [];
    await hook('store-webhook', STORE_SECRET, '/stop', chatId).expect(200);
    expect(String(sent().at(-1)?.body.text)).toContain('중지되었습니다');
    // A new chat uses Telegram's language.
    await api.http
      .post('/api/v1/telegram/store-webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', STORE_SECRET)
      .send({
        update_id: 2,
        message: {
          text: 'hi',
          chat: { id: 62_000, type: 'private' },
          from: { language_code: 'uz' },
        },
      })
      .expect(200);
    expect(String(sent().at(-1)?.body.text)).toContain('Bu bot Haydar');
  });

  it('sends store notices on the store bot and bakery notices on the bakery bot', async () => {
    const both = await api.register('Both Bots');
    const bakeryChat = await connectBakery(both);
    const storeChat = await connectStore(both);
    calls = [];
    const s = await notice(both.userId, storeId, 'checkout.refund_request', {});
    const b = await notice(both.userId, bakeryId, 'payment.approved', { amount: 5000 });
    const client = await notice(both.userId, storeId, 'client.points_added', {
      points: 120,
      balance: 900,
    });
    expect(await telegram.sendPending()).toBe(3);
    const out = sent();
    const byText = (part: string) => out.find((c) => String(c.body.text).includes(part))!;
    const refund = byText('asked for a refund');
    expect(refund).toMatchObject({ token: STORE_TOKEN, body: { chat_id: String(storeChat) } });
    expect(String(refund.body.text)).toContain('<b>Tg Corner Store</b>');
    expect(String(refund.body.text)).not.toContain('Grok Bot:');
    expect(refund.body.reply_markup).toMatchObject({
      inline_keyboard: [[{ url: `https://haydar.store/store/app/notifications?org=${storeId}` }]],
    });
    const pay = byText('5,000 won');
    expect(pay).toMatchObject({ token: BAKERY_TOKEN, body: { chat_id: String(bakeryChat) } });
    expect(String(pay.body.text)).not.toContain('Grok Bot:');
    const points = byText('120 points');
    expect(points.token).toBe(STORE_TOKEN);
    expect(String(points.body.text)).not.toContain('Grok Bot:');
    expect(points.body.reply_markup).toMatchObject({
      inline_keyboard: [[{ url: 'https://haydar.store/client' }]],
    });
    // One send per notice.
    for (const n of [s, b, client]) expect(await telegramSentAt(n)).not.toBeNull();
    expect(await telegram.sendPending()).toBe(0);
  });

  it('leaves a store notice unsent when the person has only the bakery bot', async () => {
    const bakeryOnly = await api.register('Bakery Only');
    await connectBakery(bakeryOnly);
    calls = [];
    const n = await notice(bakeryOnly.userId, storeId, 'checkout.refund_request', {});
    expect(await telegram.sendPending()).toBe(0);
    expect(sent()).toHaveLength(0);
    expect(await telegramSentAt(n)).toBeNull();
  });

  it('a blocked store bot forgets only the store link', async () => {
    const person = await api.register('Blocks Store Bot');
    await connectBakery(person);
    await connectStore(person);
    await notice(person.userId, storeId, 'checkout.refund_request', {});
    failFor = { token: STORE_TOKEN, status: 403, description: 'Forbidden: bot was blocked' };
    expect(await telegram.sendPending()).toBe(0);
    expect((await api.as(person).get('/me/telegram/store').expect(200)).body.connected).toBe(false);
    expect((await api.as(person).get('/me/telegram').expect(200)).body.connected).toBe(true);
  });

  it('disconnects from Settings', async () => {
    const person = await api.register('Store Disconnect');
    await connectStore(person);
    await api.as(person).delete('/me/telegram/store').expect(204);
    await api.as(person).delete('/me/telegram/store').expect(404);
    expect(sent().at(-1)?.token).toBe(STORE_TOKEN);
  });

  it('one chat serves a client account and a store account at once (decided 2026-12-11)', async () => {
    const asClient = await api.register('Same Person');
    const asStore = await api.register('Same Person');
    const shared = 63_000;
    const linkTo = async (session: Session) => {
      const link = await api.as(session).post('/me/telegram/store/link').expect(201);
      const code = new URL(link.body.url).searchParams.get('start');
      await hook('store-webhook', STORE_SECRET, `/start ${code}`, shared).expect(200);
    };
    const connected = async (session: Session) =>
      (await api.as(session).get('/me/telegram/store').expect(200)).body.connected as boolean;

    // Connecting the second account no longer disconnects the first.
    await linkTo(asClient);
    await linkTo(asStore);
    expect(await connected(asClient)).toBe(true);
    expect(await connected(asStore)).toBe(true);

    // Each notice reaches the chat, marked with the app it belongs to.
    calls = [];
    await notice(asClient.userId, storeId, 'client.points_added', { points: 5, balance: 5 });
    await notice(asStore.userId, storeId, 'checkout.refund_request', {});
    expect(await telegram.sendPending()).toBe(2);
    const texts = sent().map((c) => String(c.body.text));
    expect(sent().every((c) => c.body.chat_id === String(shared))).toBe(true);
    expect(texts.find((x) => x.includes('5 points'))).toMatch(/^<i>HayPay<\/i>\n/);
    expect(texts.find((x) => x.includes('asked for a refund'))).toMatch(/^<i>Store app<\/i>\n/);
    expect(texts.every((x) => !x.includes('Grok Bot:'))).toBe(true);

    // Disconnecting one in the app leaves the other, and says so in the chat.
    calls = [];
    await api.as(asClient).delete('/me/telegram/store').expect(204);
    expect(await connected(asClient)).toBe(false);
    expect(await connected(asStore)).toBe(true);
    expect(String(sent().at(-1)?.body.text)).toContain('Your other Haydar account still sends');

    // A chat with one account again gets plain notices.
    calls = [];
    await notice(asStore.userId, storeId, 'checkout.refund_request', {});
    expect(await telegram.sendPending()).toBe(1);
    expect(String(sent().at(-1)?.body.text)).not.toContain('Store app');

    // /stop in the chat stops every account linked to it.
    await linkTo(asClient);
    await hook('store-webhook', STORE_SECRET, '/stop', shared).expect(200);
    expect(await connected(asClient)).toBe(false);
    expect(await connected(asStore)).toBe(false);
  });

  it('needs a signed-in person', async () => {
    await api.http.get('/api/v1/me/telegram/store').expect(401);
    await api.http.post('/api/v1/me/telegram/store/link').expect(401);
    await api.http.delete('/api/v1/me/telegram/store').expect(401);
  });
});

describe('Store bot fallback and absence', () => {
  it('sends store notices on the bakery bot when the fallback flag is on', async () => {
    const fb = await createTestApp({ ...base(), STORE_NOTICES_FALLBACK_TO_BAKERY_BOT: 'true' });
    const a = new Api(fb);
    const svc = fb.get(TelegramService);
    const person = await a.register('Fallback Person');
    const chatId = await connectBakery(person, a);
    calls = [];
    await notice(person.userId, storeId, 'checkout.refund_request', {});
    await svc.sendPending();
    const mine = sent().filter((c) => c.body.chat_id === String(chatId));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.token).toBe(BAKERY_TOKEN);
    await fb.close();
  });

  it('without a store bot, everything stays on the bakery bot as before', async () => {
    const plain = await createTestApp({
      ...base(),
      TELEGRAM_STORE_BOT_TOKEN: '',
      TELEGRAM_STORE_WEBHOOK_SECRET: '',
    });
    const a = new Api(plain);
    const svc = plain.get(TelegramService);
    const person = await a.register('No Store Bot');
    expect((await a.as(person).get('/me/telegram/store').expect(200)).body.available).toBe(false);
    expect((await a.as(person).post('/me/telegram/store/link').expect(503)).body.error.code).toBe(
      'TELEGRAM_NOT_CONFIGURED',
    );
    await a.http
      .post('/api/v1/telegram/store-webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', STORE_SECRET)
      .send({ update_id: 1 })
      .expect(404);
    const chatId = await connectBakery(person, a);
    calls = [];
    await notice(person.userId, storeId, 'checkout.refund_request', {});
    await svc.sendPending();
    const mine = sent().filter((c) => c.body.chat_id === String(chatId));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.token).toBe(BAKERY_TOKEN);
    await plain.close();
  });
});
