import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ level: 2, yes: true, asked: [] as string[] }));
vi.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0 },
  getEnrolledLevelAsync: () => Promise.resolve(phone.level),
  authenticateAsync: (o: { promptMessage: string }) => {
    phone.asked.push(o.promptMessage);
    return Promise.resolve({ success: phone.yes });
  },
}));
vi.mock('./db', () => ({ db: { get: () => null, set: () => undefined } }));
vi.mock('./i18n', () => ({ t: (s: string) => s }));
vi.mock('./setup', () => ({ app: () => ({ name: 'Test' }) }));

import { forgetProof, prove } from './lock';

beforeEach(() => {
  vi.useRealTimers();
  forgetProof();
  Object.assign(phone, { level: 2, yes: true, asked: [] });
});

describe('proving who approves money', () => {
  it('asks, and a no stops it', async () => {
    phone.yes = false;
    expect(await prove('Approve ₩1,000')).toBe(false);
    expect(phone.asked).toEqual(['Approve ₩1,000']);
  });
  it('asks once for several in two minutes, then again', async () => {
    vi.useFakeTimers({ now: 1_000_000_000 });
    expect(await prove('one')).toBe(true);
    expect(await prove('two')).toBe(true);
    expect(phone.asked).toEqual(['one']);
    vi.advanceTimersByTime(121_000);
    await prove('three');
    expect(phone.asked).toEqual(['one', 'three']);
  });
  it('asks the next person again after signing out', async () => {
    await prove('one');
    forgetProof();
    await prove('two');
    expect(phone.asked).toEqual(['one', 'two']);
  });
  it('lets a phone without a screen lock through', async () => {
    phone.level = 0;
    expect(await prove('one')).toBe(true);
    expect(phone.asked).toEqual([]);
  });
});
