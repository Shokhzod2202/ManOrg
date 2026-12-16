import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { weekdayIn } from '../../src/common/time';
import { newKey } from '../../src/storage/storage-keys';
import { StorageService } from '../../src/storage/storage.service';
import { CatalogPostsService } from '../../src/telegram/catalog-posts.service';
import { queueDeliveryPosts } from '../../src/telegram/group-posts';
import { TelegramGroupsService } from '../../src/telegram/telegram-groups.service';
import { Api, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

/**
 * Decided 2026-12-10 (owner): distributors connect Telegram groups, topics and channels to the
 * store bot; each chat chooses which delivery messages it gets, and the catalog is posted there
 * on a schedule or at once. Bakeries keep the bakery bot.
 */
const BAKERY_TOKEN = '111111:bakery-token';
const STORE_TOKEN = '222222:store-token';
const STORE_SECRET = 'store-webhook-secret-00001';
const BAKERY_SECRET = 'bakery-webhook-secret-0001';

interface Call {
  method: string;
  token: string;
  body: Record<string, unknown>;
  multipart: boolean;
}
let calls: Call[] = [];
let fake: Server;
let port = 0;
let app: INestApplication;
let api: Api;
let groups: TelegramGroupsService;
let catalog: CatalogPostsService;
let dist: { id: string; admin: Session };
let other: { id: string; admin: Session };
let bakery: { id: string; admin: Session };
let store: { id: string; admin: Session };
let clerk: Session;
let chat = -100_500;

beforeAll(async () => {
  fake = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '') ?? [];
      const multipart = /multipart/.test(req.headers['content-type'] ?? '');
      calls.push({
        method: method ?? '',
        token: token ?? '',
        body: multipart ? { raw } : raw ? JSON.parse(raw) : {},
        multipart,
      });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ ok: true, result: { message_id: calls.length } }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  port = (fake.address() as AddressInfo).port;
  await resetDatabase();
  app = await createTestApp({
    TELEGRAM_BOT_TOKEN: BAKERY_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: BAKERY_SECRET,
    TELEGRAM_STORE_BOT_TOKEN: STORE_TOKEN,
    TELEGRAM_STORE_WEBHOOK_SECRET: STORE_SECRET,
    TELEGRAM_API_URL: `http://127.0.0.1:${port}`,
    STORE_APP_URL: 'https://haydar.store/store',
  });
  api = new Api(app);
  groups = app.get(TelegramGroupsService);
  catalog = app.get(CatalogPostsService);
  const org = async (name: string, type: 'distributor' | 'contractor' | 'provider') => {
    const admin = await api.register(`${name} Admin`);
    return { id: await api.createOrganization(admin, name, type), admin };
  };
  dist = await org('Halal Wholesale', 'distributor');
  other = await org('Other Wholesale', 'distributor');
  bakery = await org('Corner Bakery', 'provider');
  store = await org('Mezana Market', 'contractor');
  clerk = await api.hireEmployee(dist.id, dist.admin, 'Warehouse Clerk');
  const d = () => api.as(dist.admin, dist.id);
  const rice = (
    await d()
      .post('/market/products')
      .send({ name: 'Basmati rice 5kg', anchorPrice: 12000 })
      .expect(201)
  ).body.id;
  const oil = (
    await d()
      .post('/market/products')
      .send({ name: 'Sunflower oil', anchorPrice: 5000 })
      .expect(201)
  ).body.id;
  await d().post('/market/products').send({ name: 'Secret', anchorPrice: 1, hidden: true });
  await d().put(`/market/products/${oil}/sale`).send({ salePrice: 4500, until: null }).expect(200);
  // A picture for the rice, in storage, as the product editor saves it.
  const key = newKey(dist.id, 'product', 'jpg');
  await app.get(StorageService).put(key, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
  await asOwner({ organizationId: dist.id, userId: dist.admin.userId }, (tx) =>
    tx.product.update({ where: { id: rice }, data: { imageUrl: key } }),
  );
  await d().post('/market/catalog-link').expect(201);
});

afterAll(async () => {
  await app.close();
  await new Promise((r) => fake.close(r));
  await disconnectDatabases();
});

beforeEach(() => {
  calls = [];
});

const storeCalls = (method: string) =>
  calls.filter((c) => c.token === STORE_TOKEN && c.method === method);

function storeHook(update: object) {
  return api.http
    .post('/api/v1/telegram/store-webhook')
    .set('X-Telegram-Bot-Api-Secret-Token', STORE_SECRET)
    .send({ update_id: 1, ...update })
    .expect(200);
}

async function code(contractorId: string | null = null) {
  return (
    await api
      .as(dist.admin, dist.id)
      .post('/telegram-groups/codes')
      .send({ contractorId })
      .expect(201)
  ).body as { code: string; command: string; addToChannelUrl?: string; channelCommand?: string };
}

const chats = async () =>
  (await api.as(dist.admin, dist.id).get('/telegram-groups').expect(200)).body as {
    available: boolean;
    botUsername: string;
    items: { id: string; kind: string; title: string; deliveryEvents: string[]; version: number }[];
  };

describe('connecting chats to the store bot', () => {
  it('gives distributors store-bot codes for groups and channels', async () => {
    const c = await code();
    expect(c.command).toMatch(/^\/connect@Haydar_store_bot [\w-]{40,}$/);
    expect(c.addToChannelUrl).toBe(
      'https://t.me/Haydar_store_bot?startchannel&admin=post_messages',
    );
    expect(c.channelCommand).toBe(`/connect ${c.code}`);
    const list = await chats();
    expect(list).toMatchObject({ available: true, botUsername: 'Haydar_store_bot', items: [] });
    // Staff cannot make codes; stores have no groups.
    await api.as(clerk, dist.id).post('/telegram-groups/codes').send({}).expect(403);
  });

  it('connects a channel from a channel post, and a group from a command', async () => {
    chat -= 1;
    await storeHook({
      channel_post: {
        message_id: 7,
        text: (await code()).channelCommand,
        chat: { id: chat, type: 'channel', title: 'Halal News' },
      },
    });
    expect(storeCalls('sendMessage').at(-1)?.body.text).toContain('Connected to');
    chat -= 1;
    await storeHook({
      message: {
        message_id: 8,
        text: (await code()).command,
        chat: { id: chat, type: 'supergroup', title: 'Buyers' },
        from: { id: 99 },
      },
    });
    const list = await chats();
    expect(list.items.map((i) => [i.title, i.kind]).sort()).toEqual([
      ['Buyers', 'group'],
      ['Halal News', 'channel'],
    ]);
    const audit = await asOwner({ organizationId: dist.id, userId: null }, (tx) =>
      tx.auditLog.count({ where: { action: 'telegram_group.connect' } }),
    );
    expect(audit).toBe(2);
  });

  it('refuses a store-bot code sent to the bakery bot', async () => {
    const c = await code();
    await api.http
      .post('/api/v1/telegram/webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', BAKERY_SECRET)
      .send({
        update_id: 2,
        message: {
          message_id: 3,
          text: `/connect ${c.code}`,
          chat: { id: -100_999, type: 'supergroup', title: 'Wrong bot' },
          from: { id: 5 },
        },
      })
      .expect(200);
    expect((await chats()).items.some((i) => i.title === 'Wrong bot')).toBe(false);
  });
});

describe('delivery messages per chat', () => {
  it('saves the events a chat gets, with its version, inside its own organization', async () => {
    const channel = (await chats()).items.find((i) => i.kind === 'channel')!;
    const r = await api
      .as(dist.admin, dist.id)
      .patch(`/telegram-groups/${channel.id}`)
      .send({ version: channel.version, deliveryEvents: ['delivery.confirmed'] })
      .expect(200);
    expect(r.body).toMatchObject({ deliveryEvents: ['delivery.confirmed'] });
    await api
      .as(dist.admin, dist.id)
      .patch(`/telegram-groups/${channel.id}`)
      .send({ version: channel.version, deliveryEvents: [] })
      .expect(409);
    await api
      .as(dist.admin, dist.id)
      .patch(`/telegram-groups/${channel.id}`)
      .send({ version: 2, deliveryEvents: ['delivery.lost'] })
      .expect(400);
    await api
      .as(other.admin, other.id)
      .patch(`/telegram-groups/${channel.id}`)
      .send({ version: 2, deliveryEvents: [] })
      .expect(404);
    await api.as(clerk, dist.id).get('/telegram-groups').expect(403);
  });

  it('posts each event only where it is switched on, through the store bot', async () => {
    const delivery = {
      id: '00000000-0000-4000-8000-00000000d001',
      provider: { id: dist.id, name: 'Halal Wholesale' },
      contractor: { id: store.id, name: 'Mezana Market' },
      deliveryDate: '2026-12-11',
      lines: [],
      pendingChange: null,
    };
    const queued = (event: 'delivery.completed' | 'delivery.confirmed') =>
      asOwner({ organizationId: dist.id, userId: null }, (tx) =>
        queueDeliveryPosts(tx, event, delivery as never),
      );
    expect(await queued('delivery.completed')).toBe(1);
    expect(await queued('delivery.confirmed')).toBe(2);
    expect(await groups.sendPosts()).toBe(3);
    expect(storeCalls('sendMessage')).toHaveLength(3);
    expect(calls.filter((c) => c.token === BAKERY_TOKEN)).toHaveLength(0);
  });
});

describe('catalog posts', () => {
  it('only for distributor admins, and a schedule needs chats and days', async () => {
    await api.as(bakery.admin, bakery.id).get('/telegram-groups/catalog-schedule').expect(403);
    await api.as(clerk, dist.id).get('/telegram-groups/catalog-schedule').expect(403);
    const s = await api
      .as(dist.admin, dist.id)
      .get('/telegram-groups/catalog-schedule')
      .expect(200);
    expect(s.body).toMatchObject({ version: 0, enabled: false, time: '09:00' });
    await api
      .as(dist.admin, dist.id)
      .put('/telegram-groups/catalog-schedule')
      .send({ version: 0, enabled: true, linkIds: [], weekdays: [1], time: '09:00' })
      .expect(400);
    await api
      .as(dist.admin, dist.id)
      .put('/telegram-groups/catalog-schedule')
      .send({ version: 0, enabled: true, linkIds: [], weekdays: [1], time: '9am' })
      .expect(400);
  });

  it('posts pictures with prices, then the list and the catalog link', async () => {
    const group = (await chats()).items.find((i) => i.kind === 'group')!;
    const r = await api
      .as(dist.admin, dist.id)
      .post('/telegram-groups/catalog-schedule/post-now')
      .send({ linkIds: [group.id] })
      .expect(200);
    expect(r.body).toEqual({ chats: 1, products: 2, pictures: 1 });
    expect(await groups.sendPosts()).toBe(1);
    const album = storeCalls('sendMediaGroup');
    expect(album).toHaveLength(1);
    expect(String(album[0]!.body.raw)).toContain('Basmati rice 5kg');
    expect(String(album[0]!.body.raw)).not.toContain('Grok Bot:');
    const text = storeCalls('sendMessage').at(-1)!.body;
    expect(String(text.text)).toContain('Sunflower oil <s>₩5,000</s> <b>₩4,500</b> 🔥');
    expect(String(text.text)).not.toContain('Grok Bot:');
    expect(String(text.text)).not.toContain('Secret');
    const button = (text.reply_markup as { inline_keyboard: { url: string }[][] }).inline_keyboard;
    expect(button[0]![0]!.url).toMatch(/^https:\/\/haydar\.store\/store\/c\//);
    // Another distributor cannot post to this chat.
    await api
      .as(other.admin, other.id)
      .post('/telegram-groups/catalog-schedule/post-now')
      .send({ linkIds: [group.id] })
      .expect(404);
  });

  it('posts on schedule once a day, and audits the schedule', async () => {
    const all = (await chats()).items.map((i) => i.id);
    const now = new Date();
    await api
      .as(dist.admin, dist.id)
      .put('/telegram-groups/catalog-schedule')
      .send({
        version: 0,
        enabled: true,
        linkIds: all,
        weekdays: [weekdayIn('Asia/Seoul', now)],
        time: '00:00',
      })
      .expect(200);
    expect(await catalog.runDue(now)).toBe(2);
    expect(await catalog.runDue(now)).toBe(0);
    const audit = await asOwner({ organizationId: dist.id, userId: null }, (tx) =>
      tx.auditLog.findFirst({ where: { action: 'telegram_catalog.schedule' } }),
    );
    expect(audit?.actorId).toBe(dist.admin.userId);
  });
});
