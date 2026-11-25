import { createHmac } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, createTestApp } from '../helpers/app';
import { asOwner, disconnectDatabases, resetDatabase } from '../helpers/db';

const BOT = '1000000000:TESTONLYTELEGRAMBOTTOKENVALUE00001';
const WEBHOOK_SECRET = 'telegram-webhook-test-secret';
const ADMIN_TELEGRAM_ID = 4200000011;
const OTHER_ADMIN_TELEGRAM_ID = 4200000012;

process.env.TELEGRAM_BOT_TOKEN = BOT;
process.env.TELEGRAM_WEBHOOK_SECRET = WEBHOOK_SECRET;
process.env.TELEGRAM_BOOTSTRAP_ADMIN_IDS = [ADMIN_TELEGRAM_ID, OTHER_ADMIN_TELEGRAM_ID].join(',');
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

const login = (id: number) =>
  api.http
    .post('/api/v1/auth/telegram')
    .send({ initData: signInitData(id) })
    .expect(200);

describe('Telegram sign-in when the bakery was made on the web', () => {
  it('does not create a second bakery, and a connected chat signs in to the same account', async () => {
    const owner = await api.register('Owner');
    const bakeryId = await api.createOrganization(owner, 'SHOHONA BAKERY');

    // Not connected yet: no account is created, and no second bakery.
    const stranger = await login(OTHER_ADMIN_TELEGRAM_ID);
    expect(stranger.body.status).toBe('not_linked');
    expect(stranger.body.tokens).toBeUndefined();
    const orgs = await asOwner({ organizationId: null, userId: owner.userId }, (tx) =>
      tx.organization.count(),
    );
    expect(orgs).toBe(1);

    // Connected in Settings (the bot stores the private chat, whose id is the Telegram user id).
    await asOwner({ organizationId: null, userId: owner.userId }, (tx) =>
      tx.telegramLink.create({ data: { userId: owner.userId, chatId: BigInt(ADMIN_TELEGRAM_ID) } }),
    );
    const first = await login(ADMIN_TELEGRAM_ID);
    expect(first.body.status).toBe('signed_in');
    expect(first.body.user.id).toBe(owner.userId);
    const me = await api.http
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${first.body.tokens.accessToken}`)
      .expect(200);
    expect(me.body.memberships).toEqual([
      expect.objectContaining({
        role: 'admin',
        status: 'active',
        organization: expect.objectContaining({ id: bakeryId }),
      }),
    ]);

    const again = await login(ADMIN_TELEGRAM_ID);
    expect(again.body.status).toBe('signed_in');
    expect(again.body.user.id).toBe(owner.userId);
    const count = await asOwner({ organizationId: null, userId: owner.userId }, (tx) =>
      tx.organization.count(),
    );
    expect(count).toBe(1);
  });
});
