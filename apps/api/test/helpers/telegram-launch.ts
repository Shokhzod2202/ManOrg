import { createHmac } from 'node:crypto';

/** Signs Mini App launch data the way Telegram does, to build valid and forged launches. */
export function signInitData(fields: Record<string, string>, botToken: string): string {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

/** A launch by Telegram user `id`, signed `ageSeconds` ago. */
export function launch(id: number, botToken: string, ageSeconds = 5): string {
  return signInitData(
    {
      auth_date: String(Math.floor(Date.now() / 1000) - ageSeconds),
      query_id: 'AAE-test',
      user: JSON.stringify({ id, first_name: 'Test', username: `user${id}` }),
    },
    botToken,
  );
}
