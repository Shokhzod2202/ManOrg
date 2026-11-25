import { createHmac } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

const BOT = '1000000000:TESTONLYTELEGRAMBOTTOKENVALUE00001';
const WEBHOOK_SECRET = 'telegram-webhook-test-secret';
const FIRST_ID = 4200000101;
const SIGNIN_ID = 4200000102;
const REGISTER_ID = 4200000103;
const CONFLICT_ID = 4200000104;
const SECOND_TG_ID = 4200000105;
const SETTINGS_ID = 4200000106;
const EXISTING_TG_ONLY_ID = 4200000107;
const BOOTSTRAP_ID = 4200000108;

process.env.TELEGRAM_BOT_TOKEN = BOT;
process.env.TELEGRAM_WEBHOOK_SECRET = WEBHOOK_SECRET;
process.env.TELEGRAM_BOOTSTRAP_ADMIN_IDS = String(BOOTSTRAP_ID);
process.env.TELEGRAM_BOOTSTRAP_ORG_NAME = 'Shohona Bakery';
process.env.TELEGRAM_BOOTSTRAP_TIMEZONE = 'Asia/Tashkent';
process.env.TELEGRAM_WEBAPP_URL = 'https://bakery.haydar.store';
process.env.TELEGRAM_API_BASE = 'http://127.0.0.1:9';
process.env.TELEGRAM_API_URL = 'http://127.0.0.1:9';

function signInitData(
  id: number,
  botToken = BOT,
  authDate = Math.floor(Date.now() / 1000),
): string {
  const fields: Record<string, string> = {
    auth_date: String(authDate),
    query_id: 'AAE',
    user: JSON.stringify({ id, first_name: 'Ada', last_name: 'Lovelace', username: 'ada' }),
  };
  const keys = Object.keys(fields).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = keys.map((key) => `${key}=${fields[key]}`).join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  return [...keys, 'hash']
    .map((key) => `${key}=${encodeURIComponent(key === 'hash' ? hash : fields[key]!)}`)
    .join('&');
}

let app: INestApplication;
let api: Api;

beforeAll(async () => {
  await resetDatabase();
  app = await createTestApp();
  api = new Api(app);
});

afterAll(async () => {
  await app.close();
  await disconnectDatabases();
});

const telegramLogin = (id: number) =>
  api.http.post('/api/v1/auth/telegram').send({ initData: signInitData(id) });

const counts = (userId: string) =>
  asOwner({ organizationId: null, userId }, async (tx) => ({
    users: await tx.user.count(),
    orgs: await tx.organization.count(),
    memberships: await tx.membership.count(),
    links: await tx.telegramLink.count(),
  }));

describe('Telegram Mini App sign-in', () => {
  it('is ready and has no demo accounts', async () => {
    await api.http.get('/api/v1/health/ready').expect(200);
    await api.http
      .post('/api/v1/auth/login')
      .send({ email: 'demo@example.com', password: 'Password123!' })
      .expect(401);
  });

  it('rejects forged initData, a bare user id, and the wrong bot token', async () => {
    await api.http
      .post('/api/v1/auth/telegram')
      .send({ initData: 'user=%7B%22id%22%3A1%7D&hash=00' })
      .expect(401);
    await api.http.post('/api/v1/auth/telegram').send({ initData: '' }).expect(400);
    const forged = signInitData(FIRST_ID, '9999999999:WRONGTOKENWRONGTOKENWRONGTOKEN0001');
    await api.http.post('/api/v1/auth/telegram').send({ initData: forged }).expect(401);
  });

  it('does not create a user, link, or organization for a first visit', async () => {
    const probe = await api.register('Counter');
    const before = await counts(probe.userId);
    const res = await telegramLogin(FIRST_ID).expect(200);
    expect(res.body).toEqual({
      status: 'not_linked',
      telegram: { name: 'Ada Lovelace', username: 'ada' },
    });
    expect(res.body.tokens).toBeUndefined();
    expect(res.body.user).toBeUndefined();
    const after = await counts(probe.userId);
    expect(after).toEqual(before);
  });

  it('does not auto-create an account or bakery for a bootstrap admin', async () => {
    const probe = await api.register('Bakery Probe');
    const before = await counts(probe.userId);
    const res = await telegramLogin(BOOTSTRAP_ID).expect(200);
    expect(res.body.status).toBe('not_linked');
    const after = await counts(probe.userId);
    expect(after).toEqual(before);
  });

  it('links the Telegram id after email sign-in, then signs in on the next launch', async () => {
    const person = await api.register('Email Owner');
    const guest = await telegramLogin(SIGNIN_ID).expect(200);
    expect(guest.body.status).toBe('not_linked');
    const linked = await api.http
      .post('/api/v1/auth/telegram/link')
      .set('Authorization', `Bearer ${person.accessToken}`)
      .send({ initData: signInitData(SIGNIN_ID) })
      .expect(200);
    expect(linked.body).toMatchObject({
      status: 'linked',
      user: { id: person.userId, telegramUserId: String(SIGNIN_ID) },
    });
    const again = await telegramLogin(SIGNIN_ID).expect(200);
    expect(again.body.status).toBe('signed_in');
    expect(again.body.user.id).toBe(person.userId);
    expect(again.body.tokens.accessToken).toBeTruthy();
    const me = await api.http
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${again.body.tokens.accessToken}`)
      .expect(200);
    expect(me.body.id).toBe(person.userId);
    expect(me.body.telegramUserId).toBe(String(SIGNIN_ID));
  });

  it('links the Telegram id after registration', async () => {
    const created = await api.http
      .post('/api/v1/auth/register')
      .send({ name: 'New Person', email: 'new.person@test.local', password: 'Password123!' })
      .expect(201);
    await api.http
      .post('/api/v1/auth/telegram/link')
      .set('Authorization', `Bearer ${created.body.tokens.accessToken}`)
      .send({ initData: signInitData(REGISTER_ID) })
      .expect(200);
    const again = await telegramLogin(REGISTER_ID).expect(200);
    expect(again.body.status).toBe('signed_in');
    expect(again.body.user.id).toBe(created.body.user.id);
  });

  it('refuses to link a Telegram id that already belongs to another account', async () => {
    const other = await api.register('Other Person');
    const res = await api.http
      .post('/api/v1/auth/telegram/link')
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ initData: signInitData(SIGNIN_ID) })
      .expect(409);
    expect(res.body.error.code).toBe('TELEGRAM_ALREADY_LINKED');
    const again = await telegramLogin(SIGNIN_ID).expect(200);
    expect(again.body.user.email).not.toBe(other.email);
  });

  it('refuses to connect a second Telegram to an account that already has one', async () => {
    const person = await api.register('One Telegram');
    await api.http
      .post('/api/v1/auth/telegram/link')
      .set('Authorization', `Bearer ${person.accessToken}`)
      .send({ initData: signInitData(CONFLICT_ID) })
      .expect(200);
    const res = await api.http
      .post('/api/v1/auth/telegram/link')
      .set('Authorization', `Bearer ${person.accessToken}`)
      .send({ initData: signInitData(SECOND_TG_ID) })
      .expect(409);
    expect(res.body.error.code).toBe('ACCOUNT_ALREADY_LINKED');
  });

  it('signs in an account that connected the chat in Settings', async () => {
    const owner = await api.register('Settings Owner');
    await asOwner({ organizationId: null, userId: owner.userId }, (tx) =>
      tx.telegramLink.create({
        data: { userId: owner.userId, chatId: BigInt(SETTINGS_ID), username: 'ada' },
      }),
    );
    const res = await telegramLogin(SETTINGS_ID).expect(200);
    expect(res.body.status).toBe('signed_in');
    expect(res.body.user.id).toBe(owner.userId);
  });

  it('still signs in an existing Telegram-only account and lets them add an email', async () => {
    const holder = await api.register('Holder');
    await asOwner({ organizationId: null, userId: holder.userId }, (tx) =>
      tx.user.create({
        data: {
          name: 'Telegram Only',
          email: null,
          passwordHash: null,
          telegramUserId: BigInt(EXISTING_TG_ONLY_ID),
          telegramUsername: 'ada',
        },
      }),
    );
    const res = await telegramLogin(EXISTING_TG_ONLY_ID).expect(200);
    expect(res.body.status).toBe('signed_in');
    expect(res.body.user.email).toBeNull();
    await api.http
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${res.body.tokens.accessToken}`)
      .send({ email: 'tg.only@test.local', password: 'Fresh-password-1' })
      .expect(200);
    await api.http
      .post('/api/v1/auth/login')
      .send({ email: 'tg.only@test.local', password: 'Fresh-password-1' })
      .expect(200);
  });

  it('requires a sign-in to link', async () => {
    await api.http
      .post('/api/v1/auth/telegram/link')
      .send({ initData: signInitData(FIRST_ID) })
      .expect(401);
  });
});
