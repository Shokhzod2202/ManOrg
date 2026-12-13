import { describe, expect, it } from 'vitest';
import { launch, signInitData } from '../../test/helpers/telegram-launch';
import { verifyInitData } from './telegram-init-data';

const TOKEN = '123456:real-bot-token';
const now = () => Math.floor(Date.now() / 1000);

describe('verifyInitData (decided 2026-12-13: Telegram Mini App sign-in)', () => {
  it('accepts launch data signed with the bot token and returns the Telegram user id', () => {
    const result = verifyInitData(launch(424242, TOKEN), TOKEN);
    expect(result?.telegramUserId).toBe(424242n);
  });

  it('refuses data signed with another token, a changed field or a missing hash', () => {
    expect(verifyInitData(launch(424242, '999:other-token'), TOKEN)).toBeNull();
    const good = new URLSearchParams(launch(424242, TOKEN));
    good.set('user', JSON.stringify({ id: 777, first_name: 'Someone else' }));
    expect(verifyInitData(good.toString(), TOKEN)).toBeNull();
    const noHash = new URLSearchParams(launch(424242, TOKEN));
    noHash.delete('hash');
    expect(verifyInitData(noHash.toString(), TOKEN)).toBeNull();
    expect(verifyInitData('', TOKEN)).toBeNull();
    expect(verifyInitData('not a query string at all', TOKEN)).toBeNull();
  });

  it('refuses old launches and ones dated in the future', () => {
    expect(verifyInitData(launch(1, TOKEN, 11 * 60), TOKEN)).toBeNull();
    expect(verifyInitData(launch(1, TOKEN, 9 * 60), TOKEN)?.telegramUserId).toBe(1n);
    expect(verifyInitData(launch(1, TOKEN, -5 * 60), TOKEN)).toBeNull();
  });

  it('refuses a signed launch without a usable user id', () => {
    const fields = { auth_date: String(now()), query_id: 'q' };
    expect(verifyInitData(signInitData(fields, TOKEN), TOKEN)).toBeNull();
    const named = { ...fields, user: JSON.stringify({ username: 'only_a_name' }) };
    expect(verifyInitData(signInitData(named, TOKEN), TOKEN)).toBeNull();
  });

  it('refuses a repeated field rather than picking one', () => {
    const data = `${launch(5, TOKEN)}&auth_date=${now()}`;
    expect(verifyInitData(data, TOKEN)).toBeNull();
  });
});
