import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp, type Session } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';
import { launch } from '../helpers/telegram-launch';

/**
 * Decided 2026-12-13 (owner): automatic sign-in inside the Telegram Mini App for accounts whose
 * Telegram is connected, matched on the signed Telegram user id; never a sign-up.
 */
const BAKERY_TOKEN = '111111:bakery-token';
const STORE_TOKEN = '222222:store-token';

let app: INestApplication;
let api: Api;
let storeAdmin: Session;
let clientAccount: Session;
let bakeryPerson: Session;
let unlinked: Session;

const SHARED_TG = 70_001; // a person's store admin and client accounts on the store bot
const BAKERY_TG = 70_002;
const STRANGER_TG = 70_003;

const signIn = (body: Record<string, unknown>, http = api.http) =>
  http.post('/api/v1/auth/telegram/signin').send(body);

const userCount = () => asOwner({ organizationId: null, userId: null }, (tx) => tx.user.count());

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp({
    TELEGRAM_BOT_TOKEN: BAKERY_TOKEN,
    TELEGRAM_WEBHOOK_SECRET: 'bakery-webhook-secret-0001',
    TELEGRAM_STORE_BOT_TOKEN: STORE_TOKEN,
    TELEGRAM_STORE_WEBHOOK_SECRET: 'store-webhook-secret-00001',
    TELEGRAM_API_URL: 'http://127.0.0.1:9',
  });
  api = new Api(app);
  storeAdmin = await api.register('Store Admin');
  clientAccount = await api.register('Client Account');
  bakeryPerson = await api.register('Bakery Person');
  unlinked = await api.register('Unlinked Person');
  await asOwner({ organizationId: null, userId: null }, async (tx) => {
    // Connections are only made in a private chat, where the chat id is the Telegram user id.
    await tx.telegramStoreChatLink.create({
      data: { userId: storeAdmin.userId, chatId: BigInt(SHARED_TG), username: 'shared' },
    });
    await tx.telegramStoreChatLink.create({
      data: { userId: clientAccount.userId, chatId: BigInt(SHARED_TG), username: 'shared' },
    });
    await tx.telegramLink.create({
      data: { userId: bakeryPerson.userId, chatId: BigInt(BAKERY_TG), username: 'baker' },
    });
  });
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

describe('POST /auth/telegram/signin', () => {
  it('signs a connected person in from a launch signed by either bot', async () => {
    const res = await signIn({ initData: launch(BAKERY_TG, STORE_TOKEN) }).expect(200);
    expect(res.body.user.id).toBe(bakeryPerson.userId);
    expect(res.body.tokens.accessToken).toBeTruthy();
    const me = await api.http
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${res.body.tokens.accessToken}`)
      .expect(200);
    expect(me.body.id).toBe(bakeryPerson.userId);
    await signIn({ initData: launch(BAKERY_TG, BAKERY_TOKEN) }).expect(200);
  });

  it('writes an audit row for each Telegram sign-in', async () => {
    await signIn({ initData: launch(BAKERY_TG, STORE_TOKEN) }).expect(200);
    const rows = await asOwner({ organizationId: null, userId: bakeryPerson.userId }, (tx) =>
      tx.auditLog.findMany({
        where: { action: 'auth.telegram_sign_in', entityId: bakeryPerson.userId },
      }),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]!.actorId).toBe(bakeryPerson.userId);
    expect(rows[0]!.after).toMatchObject({ telegramUserId: String(BAKERY_TG) });
  });

  it('asks which account when one Telegram is connected to several, then signs in the pick', async () => {
    const res = await signIn({ initData: launch(SHARED_TG, STORE_TOKEN) }).expect(200);
    expect(res.body.tokens).toBeUndefined();
    expect(res.body.accounts.map((a: { id: string }) => a.id).sort()).toEqual(
      [storeAdmin.userId, clientAccount.userId].sort(),
    );
    const picked = await signIn({
      initData: launch(SHARED_TG, STORE_TOKEN),
      userId: storeAdmin.userId,
    }).expect(200);
    expect(picked.body.user.id).toBe(storeAdmin.userId);
  });

  it('never signs in an account that is not connected to this Telegram user', async () => {
    const res = await signIn({
      initData: launch(SHARED_TG, STORE_TOKEN),
      userId: unlinked.userId,
    }).expect(401);
    expect(res.body.error.code).toBe('TELEGRAM_NOT_LINKED');
  });

  it('never creates an account for a Telegram user with no connected account', async () => {
    const before = await userCount();
    const res = await signIn({ initData: launch(STRANGER_TG, STORE_TOKEN) }).expect(401);
    expect(res.body.error.code).toBe('TELEGRAM_NOT_LINKED');
    expect(await userCount()).toBe(before);
  });

  it('refuses forged, stale or unsigned launch data', async () => {
    const forged = await signIn({ initData: launch(BAKERY_TG, '333:not-our-bot') }).expect(401);
    expect(forged.body.error.code).toBe('TELEGRAM_LAUNCH_INVALID');
    await signIn({ initData: launch(BAKERY_TG, STORE_TOKEN, 30 * 60) }).expect(401);
    const unsigned = new URLSearchParams({
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: BAKERY_TG }),
    }).toString();
    await signIn({ initData: unsigned }).expect(401);
  });

  it('stops matching once the person disconnects Telegram', async () => {
    await api.as(bakeryPerson).delete('/me/telegram').expect(204);
    const res = await signIn({ initData: launch(BAKERY_TG, BAKERY_TOKEN) }).expect(401);
    expect(res.body.error.code).toBe('TELEGRAM_NOT_LINKED');
  });

  it('validates the body', async () => {
    await signIn({}).expect(400);
    await signIn({ initData: 'x', userId: 'not-a-uuid' }).expect(400);
    await signIn({ initData: 'x', extra: true }).expect(400);
  });

  it('is rate-limited like sign-in', async () => {
    const limited = await createTestApp({
      TELEGRAM_STORE_BOT_TOKEN: STORE_TOKEN,
      TELEGRAM_STORE_WEBHOOK_SECRET: 'store-webhook-secret-00001',
      AUTH_RATE_LIMIT_PER_MINUTE: '2',
    });
    try {
      const http = request(limited.getHttpServer());
      const body = { initData: launch(STRANGER_TG, STORE_TOKEN) };
      await signIn(body, http).expect(401);
      await signIn(body, http).expect(401);
      const res = await signIn(body, http).expect(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });
});
